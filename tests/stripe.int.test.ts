// Stripe checkout and its webhook (PRD §3.7), with Stripe stubbed and the webhook signed
// with a test secret.
import { createHmac } from 'node:crypto'

import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { cancelSubscriptionWith } from '~/features/account/cancel-subscription.server'
import { billingPortal, startCheckout } from '~/features/billing/checkout.server'
import { plusPage } from '~/features/billing/plus.server'
import { setupStripe } from '~/features/billing/stripe-setup.server'
import { stubPaystack } from '~/shared/platform/paystack'
import {
  STRIPE_API_VERSION,
  checkoutBody,
  stripeApi,
  stubStripe,
  type StripeApi,
} from '~/shared/platform/stripe'
import { stripeWebhook } from '~/features/billing/webhook.server'
import { rollUp } from '~/features/stats/rollup.server'
import { createDb } from '~/shared/db/client'
import { hasPlus } from '~/shared/db/plus'
import { clearSettingsCache } from '~/shared/db/settings'
import { dailyStats, entitlements, payments, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const withPaystack = (stripe: StripeApi) => ({ stripe, paystack: stubPaystack().paystack })

const SECRET = 'whsec_test_only'
process.env.STRIPE_WEBHOOK_SECRET = SECRET

const now = new Date('2026-03-10T12:00:00Z')
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const origin = 'https://geobrand.test'

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, settings, entitlements, payments, daily_stats restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
    { id: 'ann', name: 'Ann', email: 'ann@example.com' },
    { id: 'guest', name: 'Guest', email: 'guest@guest.invalid', isAnonymous: true },
  ])
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  clearSettingsCache()
})

const completed = (over: Record<string, unknown> = {}, at = now) => ({
  id: 'evt_1',
  type: 'checkout.session.completed',
  created: Math.floor(at.getTime() / 1000),
  data: {
    object: {
      id: 'cs_1',
      payment_status: 'paid',
      amount_total: 299,
      currency: 'usd',
      subscription: 'sub_1',
      invoice: 'in_1',
      metadata: { userId: 'ann', plan: 'monthly' },
      ...over,
    },
  },
})

/** A request signed as Stripe signs it. */
function signed(event: unknown, { secret = SECRET, at = now } = {}) {
  const body = JSON.stringify(event)
  const t = Math.floor(at.getTime() / 1000)
  const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')
  return new Request('https://geobrand.test/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': `t=${t},v1=${v1}` },
    body,
  })
}

describe('the setup command', () => {
  it('creates the product once, however many times it runs', async () => {
    const { stripe, products, created } = stubStripe()
    expect(await setupStripe(stripe)).toBe(true)
    expect(await setupStripe(stripe)).toBe(false)
    expect([...products]).toEqual(['geobrand-plus'])
    expect(created).toEqual(['geobrand-plus'])
  })

  it('asks Stripe for a card-only checkout session', () => {
    const body = checkoutBody({
      mode: 'subscription',
      amount: 299,
      interval: 'month',
      userId: 'ann',
      plan: 'monthly',
      successUrl: 'https://geobrand.test/plus',
      cancelUrl: 'https://geobrand.test/plus',
    })
    expect(body.payment_method_types).toEqual(['card'])
  })
})

describe('starting a checkout', () => {
  it('charges the price in settings, and the next one after a change charges the new one', async () => {
    const { stripe, checkouts } = stubStripe()
    await startCheckout(db, stripe, { userId: 'ann', now, plan: 'monthly', origin })
    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, monthly: { USD: 399 } },
    })
    await startCheckout(db, stripe, { userId: 'ann', now, plan: 'monthly', origin })
    expect(checkouts.map((c) => c.amount)).toEqual([299, 399])
    expect(checkouts[1]).toMatchObject({ mode: 'subscription', interval: 'month', userId: 'ann' })
  })

  it('sends lifetime as a one-off payment', async () => {
    const { stripe, checkouts } = stubStripe()
    await startCheckout(db, stripe, { userId: 'ann', now, plan: 'lifetime', origin })
    expect(checkouts[0]).toMatchObject({ mode: 'payment', amount: 5000 })
    expect(checkouts[0]?.interval).toBeUndefined()
  })

  it('refuses a second subscription while the first is in its grace after the period end', async () => {
    const { stripe } = stubStripe()
    await stripeWebhook(db, signed(completed()), now)
    // the first month ended 04-10 12:00; on 04-11 its renewal is not charged yet
    const during = new Date('2026-04-11T12:00:00Z')
    await expect(
      startCheckout(db, stripe, { userId: 'ann', now: during, plan: 'yearly', origin }),
    ).rejects.toThrow('already on')
  })

  it('refuses a guest, a player who has Plus, and a plan with no price', async () => {
    const { stripe, checkouts } = stubStripe()
    await expect(
      startCheckout(db, stripe, { userId: 'guest', now, plan: 'monthly', origin }),
    ).rejects.toThrow('Create an account first')
    await db
      .insert(entitlements)
      .values({ userId: 'ann', kind: 'lifetime', provider: 'admin', activeUntil: null })
    await expect(
      startCheckout(db, stripe, { userId: 'ann', now, plan: 'monthly', origin }),
    ).rejects.toThrow('already on')
    await db.delete(entitlements)
    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, yearly: {} },
    })
    await expect(
      startCheckout(db, stripe, { userId: 'ann', now, plan: 'yearly', origin }),
    ).rejects.toThrow('not on sale')
    expect(checkouts).toEqual([])
  })
})

describe('the webhook', () => {
  it('turns a paid checkout into one payment and one entitlement, however often it is replayed', async () => {
    for (let i = 0; i < 3; i++) {
      expect((await stripeWebhook(db, signed(completed()), now)).status).toBe(200)
    }
    expect(await db.select().from(payments)).toMatchObject([
      { userId: 'ann', providerRef: 'in_1', amount: 299, currency: 'USD', kind: 'monthly' },
    ])
    expect(await db.select().from(entitlements)).toMatchObject([
      {
        userId: 'ann',
        kind: 'monthly',
        provider: 'stripe',
        providerRef: 'sub_1',
        activeUntil: new Date('2026-04-13T12:00:00Z'),
      },
    ])
    expect(await hasPlus(db, 'ann', now)).toBe(true)
  })

  it('makes a lifetime purchase last for life', async () => {
    const event = completed({
      subscription: null,
      invoice: null,
      payment_intent: 'pi_1',
      amount_total: 5000,
      metadata: { userId: 'ann', plan: 'lifetime' },
    })
    await stripeWebhook(db, signed(event), now)
    expect(await db.select().from(entitlements)).toMatchObject([
      { kind: 'lifetime', providerRef: 'pi_1', activeUntil: null },
    ])
  })

  it('refuses a wrong secret, a stale signature and a missing one, and writes nothing', async () => {
    const wrong = signed(completed(), { secret: 'whsec_other' })
    const stale = signed(completed(), { at: new Date(now.getTime() - 10 * 60_000) })
    const none = new Request('https://geobrand.test/x', { method: 'POST', body: '{}' })
    for (const request of [wrong, stale, none])
      expect((await stripeWebhook(db, request, now)).status).toBe(400)
    expect(await db.select().from(payments)).toEqual([])
    expect(await db.select().from(entitlements)).toEqual([])
  })

  it('answers 200 to an event it does not act on, and to an unpaid checkout', async () => {
    const other = { ...completed(), type: 'customer.created' }
    expect((await stripeWebhook(db, signed(other), now)).status).toBe(200)
    const unpaid = completed({ payment_status: 'unpaid' })
    expect((await stripeWebhook(db, signed(unpaid), now)).status).toBe(200)
    expect(await db.select().from(payments)).toEqual([])
  })

  it('keeps a payment, with no user, when the user is deleted', async () => {
    await stripeWebhook(db, signed(completed()), now)
    await db.delete(user).where(eq(user.id, 'ann'))
    expect(await db.select().from(payments)).toMatchObject([{ userId: null, amount: 299 }])
    expect(await db.select().from(entitlements)).toEqual([])
  })

  it('records the payment with no user when the user was deleted before the webhook arrived', async () => {
    await stripeWebhook(
      db,
      signed(completed({ metadata: { userId: 'gone', plan: 'monthly' } })),
      now,
    )
    expect(await db.select().from(payments)).toMatchObject([{ userId: null }])
    expect(await db.select().from(entitlements)).toEqual([])
  })
})

describe('the nightly rollup of payments', () => {
  it('counts a day’s buys and adds up its revenue in US cents, a non-dollar payment at the rate in settings', async () => {
    await db
      .update(settings)
      .set({ json: { round1Date: '2026-03-01', exchangeRates: { KES: 0.0077 } } })
    clearSettingsCache()
    const day = new Date('2026-03-09T10:00:00Z')
    await db.insert(payments).values([
      {
        provider: 'stripe',
        providerRef: 'a',
        amount: 299,
        currency: 'USD',
        kind: 'monthly',
        createdAt: day,
      },
      // 200 000 KES cents = 2 000 KES = 15.40 USD
      {
        provider: 'paystack',
        providerRef: 'b',
        amount: 200_000,
        currency: 'KES',
        kind: 'yearly',
        createdAt: day,
      },
      // another day, and a refunded one: neither counts
      {
        provider: 'stripe',
        providerRef: 'c',
        amount: 5000,
        currency: 'USD',
        kind: 'lifetime',
        createdAt: new Date('2026-03-08T10:00:00Z'),
      },
      {
        provider: 'stripe',
        providerRef: 'd',
        amount: 2400,
        currency: 'USD',
        kind: 'yearly',
        createdAt: day,
        status: 'refunded',
      },
    ])

    await rollUp(db, now)
    await rollUp(db, now)

    expect(await db.select().from(dailyStats)).toMatchObject([
      { date: '2026-03-09', plusBuys: 2, revenue: 299 + 1540 },
    ])
  })

  it('counts a renewal in revenue but not as a Plus buy', async () => {
    const [plus] = await db
      .insert(entitlements)
      .values({
        userId: 'ann',
        kind: 'monthly',
        provider: 'stripe',
        providerRef: 'sub_1',
        activeUntil: new Date('2026-03-12T00:00:00Z'),
      })
      .returning()
    const row = (providerRef: string, createdAt: string) => ({
      userId: 'ann',
      provider: 'stripe' as const,
      providerRef,
      amount: 299,
      currency: 'USD',
      kind: 'monthly' as const,
      entitlementId: plus!.id,
      createdAt: new Date(createdAt),
    })
    // bought a month before, renewed on the day
    await db
      .insert(payments)
      .values([row('in_1', '2026-02-09T10:00:00Z'), row('in_2', '2026-03-09T10:00:00Z')])

    await rollUp(db, now)

    expect(await db.select().from(dailyStats)).toMatchObject([
      { date: '2026-03-09', plusBuys: 0, revenue: 299 },
    ])
  })
})

const event = (type: string, object: Record<string, unknown>, at = now) => ({
  id: `evt_${type}_${at.getTime()}`,
  type,
  created: Math.floor(at.getTime() / 1000),
  data: { object },
})
const send = (e: unknown, at = now) => stripeWebhook(db, signed(e, { at }), at)
const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)

const renewal = (over: Record<string, unknown> = {}) => ({
  id: 'in_2',
  subscription: 'sub_1',
  billing_reason: 'subscription_cycle',
  amount_paid: 299,
  currency: 'usd',
  lines: { data: [{ period: { end: unix('2026-05-10T12:00:00Z') } }] },
  ...over,
})

describe('the subscription lifecycle', () => {
  const later = new Date('2026-04-10T12:00:00Z')
  beforeEach(async () => {
    await send(completed())
  })

  it('moves activeUntil on the same entitlement for a renewal, and adds one payment, once', async () => {
    for (let i = 0; i < 2; i++) await send(event('invoice.paid', renewal(), later), later)

    expect(await db.select().from(entitlements)).toMatchObject([
      { providerRef: 'sub_1', activeUntil: new Date('2026-05-13T12:00:00Z') },
    ])
    const rows = await db.select().from(payments).orderBy(payments.id)
    expect(rows.map((p) => p.providerRef)).toEqual(['in_1', 'in_2'])
  })

  it('does not count the first invoice again, which the checkout wrote', async () => {
    await send(
      event('invoice.paid', renewal({ id: 'in_1', billing_reason: 'subscription_create' })),
    )
    expect(await db.select().from(payments)).toHaveLength(1)
  })

  it('keeps Plus through a cancel, and ends it when the subscription is deleted at the period end', async () => {
    const cancel = event('customer.subscription.updated', {
      id: 'sub_1',
      cancel_at_period_end: true,
    })
    expect((await send(cancel)).status).toBe(200)
    expect(await hasPlus(db, 'ann', new Date('2026-04-09T12:00:00Z'))).toBe(true)
    expect(await hasPlus(db, 'ann', new Date('2026-04-10T13:00:00Z'))).toBe(true)

    await send(event('customer.subscription.deleted', { id: 'sub_1' }, later), later)
    expect(await hasPlus(db, 'ann', new Date('2026-04-10T12:00:01Z'))).toBe(false)
  })

  it('keeps Plus while the renewal is not yet charged, and a late renewal moves it on', async () => {
    // an hour, a day and two days past the period end: the invoice is not paid yet
    for (const at of ['2026-04-10T13:00:00Z', '2026-04-11T12:00:00Z', '2026-04-12T12:00:00Z'])
      expect(await hasPlus(db, 'ann', new Date(at))).toBe(true)
    const paidLate = new Date('2026-04-12T12:00:00Z')
    await send(event('invoice.paid', renewal(), paidLate), paidLate)
    expect(await hasPlus(db, 'ann', new Date('2026-04-13T13:00:00Z'))).toBe(true)
    expect(await hasPlus(db, 'ann', new Date('2026-05-12T12:00:00Z'))).toBe(true)
  })

  it('ends Plus when the subscription is deleted before its period is over', async () => {
    const early = new Date('2026-03-20T00:00:00Z')
    expect(await hasPlus(db, 'ann', new Date('2026-03-21T00:00:00Z'))).toBe(true)
    await send(event('customer.subscription.deleted', { id: 'sub_1' }, early), early)
    expect(await hasPlus(db, 'ann', new Date('2026-03-21T00:00:00Z'))).toBe(false)
  })

  it('ends Plus when the grace after the period runs out with no renewal', async () => {
    expect(await hasPlus(db, 'ann', new Date('2026-04-13T12:00:01Z'))).toBe(false)
  })

  it('revokes Plus for a refund, and leaves a partial one alone', async () => {
    await send(event('charge.refunded', { id: 'ch_1', invoice: 'in_1', refunded: false }))
    expect(await hasPlus(db, 'ann', now)).toBe(true)

    await send(event('charge.refunded', { id: 'ch_1', invoice: 'in_1', refunded: true }))
    expect(await hasPlus(db, 'ann', now)).toBe(false)
    expect((await db.select().from(payments))[0]?.status).toBe('refunded')
  })

  it('revokes Plus for a chargeback on a subscription, which names a charge and a payment intent and no invoice', async () => {
    const { stripe, invoices } = stubStripe()
    invoices.set('pi_1', 'in_1')
    const dispute = event('charge.dispute.created', { charge: 'ch_1', payment_intent: 'pi_1' })
    await stripeWebhook(db, signed(dispute), now, stripe)
    expect(await hasPlus(db, 'ann', now)).toBe(false)
    expect((await db.select().from(payments))[0]?.status).toBe('disputed')
  })

  it('revokes Plus for a chargeback on a one-off lifetime purchase', async () => {
    await db.delete(entitlements)
    await send(
      completed({
        subscription: null,
        invoice: null,
        payment_intent: 'pi_9',
        id: 'cs_9',
        metadata: { userId: 'ann', plan: 'lifetime' },
      }),
    )
    expect(await hasPlus(db, 'ann', later)).toBe(true)

    await send(event('charge.dispute.created', { charge: 'ch_9', payment_intent: 'pi_9' }))
    expect(await hasPlus(db, 'ann', later)).toBe(false)
    expect((await db.select().from(payments)).map((p) => p.status)).toContain('disputed')
  })
})

describe('deleting an account', () => {
  it('cancels its subscription first', async () => {
    const { stripe, cancelled } = stubStripe()
    await send(completed())
    await cancelSubscriptionWith(db, withPaystack(stripe), 'ann', now)
    expect(cancelled).toEqual(['sub_1'])
  })

  it('does not ask Stripe about a one-off purchase or a grant by hand', async () => {
    const { stripe, cancelled } = stubStripe()
    await db.insert(entitlements).values([
      {
        userId: 'ann',
        kind: 'lifetime',
        provider: 'stripe',
        providerRef: 'pi_1',
        activeUntil: null,
      },
      { userId: 'ann', kind: 'lifetime', provider: 'admin', activeUntil: null },
    ])
    await cancelSubscriptionWith(db, withPaystack(stripe), 'ann', now)
    expect(cancelled).toEqual([])
  })

  it('throws when Stripe fails, and the user row is untouched', async () => {
    await send(completed())
    const failing = {
      ...stubStripe().stripe,
      cancelSubscription: async () => {
        throw new Error('Stripe is down')
      },
    }
    await expect(cancelSubscriptionWith(db, withPaystack(failing), 'ann', now)).rejects.toThrow(
      'Stripe is down',
    )
    expect(await db.select().from(user).where(eq(user.id, 'ann'))).toHaveLength(1)
  })
})

describe('a player whose first subscription ended and who subscribed again', () => {
  beforeEach(async () => {
    await db.insert(entitlements).values([
      {
        userId: 'ann',
        kind: 'monthly',
        provider: 'stripe',
        providerRef: 'sub_old',
        activeUntil: new Date('2026-01-10T00:00:00Z'),
        subscriptionEndedAt: new Date('2026-01-10T00:00:00Z'),
      },
      {
        userId: 'ann',
        kind: 'yearly',
        provider: 'stripe',
        providerRef: 'sub_new',
        activeUntil: new Date('2027-03-01T00:00:00Z'),
      },
    ])
  })

  it('is sent to the portal of the running subscription', async () => {
    const urls: string[] = []
    const { stripe } = stubStripe()
    const spy = { ...stripe, portalUrl: async (id: string) => (urls.push(id), 'https://x.test') }
    await billingPortal(db, withPaystack(spy), { userId: 'ann', now, origin })
    expect(urls).toEqual(['sub_new'])
  })

  it('cancels only the running subscription when the account is deleted', async () => {
    const { stripe, cancelled } = stubStripe()
    await cancelSubscriptionWith(db, withPaystack(stripe), 'ann', now)
    expect(cancelled).toEqual(['sub_new'])
  })

  it('has nothing to manage once the running one has ended', async () => {
    const { stripe } = stubStripe()
    await db.update(entitlements).set({ subscriptionEndedAt: new Date('2026-03-10T11:00:00Z') })
    expect(await billingPortal(db, withPaystack(stripe), { userId: 'ann', now, origin })).toBeNull()
  })
})

describe('a subscription that Stripe has not ended', () => {
  // first period 03-10 to 04-10, its grace to 04-13, and no renewal ever paid
  const lapsed = new Date('2026-04-20T12:00:00Z')
  const pageOf = (at: Date) => plusPage(db, { userId: 'ann', now: at })

  beforeEach(async () => {
    await send(completed())
  })

  it('is refused a new checkout, subscription or lifetime, until Stripe ends it', async () => {
    const { stripe, checkouts } = stubStripe()
    expect(await hasPlus(db, 'ann', lapsed)).toBe(false)
    for (const plan of ['monthly', 'lifetime'] as const)
      await expect(
        startCheckout(db, stripe, { userId: 'ann', now: lapsed, plan, origin }),
      ).rejects.toThrow('already have a subscription')
    expect(checkouts).toEqual([])

    await send(event('customer.subscription.deleted', { id: 'sub_1' }, lapsed), lapsed)
    await startCheckout(db, stripe, { userId: 'ann', now: lapsed, plan: 'monthly', origin })
    expect(checkouts).toHaveLength(1)
  })

  it('is offered for management by the Plus page, and the portal opens it', async () => {
    const { stripe } = stubStripe()
    expect(await pageOf(lapsed)).toMatchObject({ plus: false, manage: true })
    expect(
      await billingPortal(db, withPaystack(stripe), { userId: 'ann', now: lapsed, origin }),
    ).toBe(`${origin}/plus?portal=stub`)

    await send(event('customer.subscription.deleted', { id: 'sub_1' }, lapsed), lapsed)
    expect(await pageOf(lapsed)).toMatchObject({ manage: false })
  })

  it('is cancelled at Stripe when its player deletes the account, once, and not again once ended', async () => {
    const { stripe, cancelled } = stubStripe()
    await cancelSubscriptionWith(db, withPaystack(stripe), 'ann', lapsed)
    expect(cancelled).toEqual(['sub_1'])

    await send(event('customer.subscription.deleted', { id: 'sub_1' }, lapsed), lapsed)
    await cancelSubscriptionWith(db, withPaystack(stripe), 'ann', lapsed)
    expect(cancelled).toEqual(['sub_1'])
  })

  it('stays not ended through a refund and through a chargeback, which end Plus only', async () => {
    await send(event('charge.refunded', { id: 'ch_1', invoice: 'in_1', refunded: true }))
    expect(await hasPlus(db, 'ann', now)).toBe(false)
    expect(await pageOf(now)).toMatchObject({ plus: false, manage: true })

    const { stripe } = stubStripe()
    stripe.invoiceOf = async () => 'in_1'
    await stripeWebhook(
      db,
      signed(event('charge.dispute.created', { charge: 'ch_1', payment_intent: 'pi_1' })),
      now,
      stripe,
    )
    expect(await pageOf(now)).toMatchObject({ manage: true })
    expect((await db.select().from(entitlements))[0]?.subscriptionEndedAt).toBeNull()
  })

  it('is marked ended by customer.subscription.deleted, at the event time', async () => {
    await send(event('customer.subscription.deleted', { id: 'sub_1' }, lapsed), lapsed)
    expect((await db.select().from(entitlements))[0]?.subscriptionEndedAt).toEqual(lapsed)
  })
})

describe('the Stripe calls', () => {
  it('say which API version they are written for', async () => {
    const seen: string[] = []
    const real = globalThis.fetch
    process.env.STRIPE_SECRET_KEY = 'sk_test_only'
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('stripe-version') ?? '')
      return new Response('{}')
    }) as typeof fetch
    try {
      await stripeApi().cancelSubscription('sub_1')
    } finally {
      globalThis.fetch = real
      delete process.env.STRIPE_SECRET_KEY
    }
    expect(seen).toEqual([STRIPE_API_VERSION])
  })
})

describe('the billing portal', () => {
  it('gives a subscriber Stripe’s page, and a player with none nothing', async () => {
    const { stripe } = stubStripe()
    await send(completed())
    expect(await billingPortal(db, withPaystack(stripe), { userId: 'ann', now, origin })).toBe(
      `${origin}/plus?portal=stub`,
    )
    expect(
      await billingPortal(db, withPaystack(stripe), { userId: 'owner', now, origin }),
    ).toBeNull()
  })
})
