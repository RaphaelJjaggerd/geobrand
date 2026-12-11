// Paystack checkout, webhook and verify on return (PRD §3.7), with Paystack stubbed and the
// webhook signed with a test secret.
import { createHmac } from 'node:crypto'

import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { cancelSubscriptionWith } from '~/features/account/cancel-subscription.server'
import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { billingPortal } from '~/features/billing/checkout.server'
import { startPaystackCheckout } from '~/features/billing/paystack-checkout.server'
import { setupPaystack } from '~/features/billing/paystack-setup.server'
import { confirmReturn, paystackWebhook } from '~/features/billing/paystack-webhook.server'
import { createDb } from '~/shared/db/client'
import { hasPlus } from '~/shared/db/plus'
import { entitlements, payments, settings, user } from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import { stubPaystack, type PaystackCharge } from '~/shared/platform/paystack'
import { stubStripe } from '~/shared/platform/stripe'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const SECRET = 'paystack_test_only'
process.env.PAYSTACK_WEBHOOK_SECRET = SECRET

const now = new Date('2026-03-10T12:00:00Z')
const later = new Date('2026-04-10T12:00:00Z')
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const origin = 'https://geobrand.test'

const KES_PRICES = {
  ...DEFAULT_SETTINGS.prices,
  monthly: { USD: 299, KES: 39_900 },
  lifetime: { USD: 5000, KES: 650_000 },
}

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, settings, entitlements, payments restart identity cascade`,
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

const savePrices = (prices: typeof KES_PRICES) =>
  adminActions.saveSettings(db, owner, { ...DEFAULT_SETTINGS, prices })

/** Paystack's `data` for a successful transaction. */
const data = (over: Record<string, unknown> = {}) => ({
  status: 'success',
  reference: 'ref_1',
  amount: 39_900,
  currency: 'KES',
  customer: { customer_code: 'CUS_1' },
  plan: { plan_code: 'PLN_1' },
  metadata: { userId: 'ann', plan: 'monthly' },
  ...over,
})

const event = (type: string, object: unknown) => ({ event: type, data: object })

/** A request signed as Paystack signs it: HMAC-SHA512 of the body. */
function signed(body: unknown, secret = SECRET) {
  const text = JSON.stringify(body)
  return new Request('https://geobrand.test/api/paystack/webhook', {
    method: 'POST',
    headers: { 'x-paystack-signature': createHmac('sha512', secret).update(text).digest('hex') },
    body: text,
  })
}

/** A stub holding the subscription that a first charge of `data()` starts. */
function paystackWithSubscription(nextPaymentDate = later) {
  const stub = stubPaystack()
  stub.subscriptions.set('CUS_1:PLN_1', { code: 'SUB_1', nextPaymentDate, emailToken: 'tok' })
  return stub
}

describe('the setup command', () => {
  it('makes each subscription plan once, however many times it runs', async () => {
    const { paystack, created } = stubPaystack()
    expect(await setupPaystack(paystack, KES_PRICES)).toBe(1)
    expect(await setupPaystack(paystack, KES_PRICES)).toBe(0)
    expect(created).toEqual([
      { name: 'plus-monthly-KES-39900', amount: 39_900, currency: 'KES', interval: 'monthly' },
    ])
  })
})

describe('starting a checkout', () => {
  const start = (
    paystack: ReturnType<typeof stubPaystack>['paystack'],
    plan: 'monthly' | 'yearly' | 'lifetime' = 'monthly',
    userId = 'ann',
  ) => startPaystackCheckout(db, paystack, { userId, now, plan, currency: 'KES', origin })

  it('uses a plan for the price in settings, and after a change a plan for the new one, leaving a running subscription on its own', async () => {
    const { paystack, initialized, created } = paystackWithSubscription()
    await savePrices(KES_PRICES)
    await start(paystack)
    await db.insert(entitlements).values({
      userId: 'owner',
      kind: 'monthly',
      provider: 'paystack',
      providerRef: 'SUB_1',
      activeUntil: later,
    })
    await savePrices({ ...KES_PRICES, monthly: { USD: 299, KES: 49_900 } })
    await start(paystack)
    await start(paystack)

    expect(created.map((c) => c.name)).toEqual(['plus-monthly-KES-39900', 'plus-monthly-KES-49900'])
    expect(initialized.map((i) => [i.plan, i.amount])).toEqual([
      ['PLN_1', 39_900],
      ['PLN_2', 49_900],
      ['PLN_2', 49_900],
    ])
    expect(initialized[0]).toMatchObject({
      email: 'ann@example.com',
      currency: 'KES',
      callbackUrl: `${origin}/api/paystack/return`,
      metadata: { userId: 'ann', plan: 'monthly' },
    })
    // the subscription that began at the old price is untouched
    expect(await db.select().from(entitlements)).toMatchObject([
      { providerRef: 'SUB_1', activeUntil: later },
    ])
  })

  it('sends lifetime as a one-off charge, with no plan', async () => {
    const { paystack, initialized, created } = stubPaystack()
    await savePrices(KES_PRICES)
    await start(paystack, 'lifetime')
    expect(initialized[0]).toMatchObject({ amount: 650_000, currency: 'KES' })
    expect(initialized[0]?.plan).toBeUndefined()
    expect(created).toEqual([])
  })

  it('refuses a guest, a player who has Plus, and a plan with no price in that currency', async () => {
    const { paystack, initialized } = stubPaystack()
    await savePrices(KES_PRICES)
    await expect(start(paystack, 'monthly', 'guest')).rejects.toThrow('Create an account first')
    await expect(start(paystack, 'yearly')).rejects.toThrow('not on sale')
    await db
      .insert(entitlements)
      .values({ userId: 'ann', kind: 'lifetime', provider: 'admin', activeUntil: null })
    await expect(start(paystack)).rejects.toThrow('already on')
    expect(initialized).toEqual([])
  })
})

describe('the webhook', () => {
  it('refuses a wrong secret and a missing signature, and writes nothing', async () => {
    const { paystack } = paystackWithSubscription()
    const body = event('charge.success', data())
    const none = new Request('https://geobrand.test/x', { method: 'POST', body: '{}' })
    for (const request of [signed(body, 'other'), none])
      expect((await paystackWebhook(db, request, now, paystack)).status).toBe(400)
    expect(await db.select().from(payments)).toEqual([])
    expect(await db.select().from(entitlements)).toEqual([])
  })

  it('turns a successful subscription charge into one payment and one entitlement, however often it is replayed', async () => {
    const { paystack } = paystackWithSubscription()
    for (let i = 0; i < 3; i++)
      expect(
        (await paystackWebhook(db, signed(event('charge.success', data())), now, paystack)).status,
      ).toBe(200)
    expect(await db.select().from(payments)).toMatchObject([
      { userId: 'ann', providerRef: 'ref_1', amount: 39_900, currency: 'KES', kind: 'monthly' },
    ])
    expect(await db.select().from(entitlements)).toMatchObject([
      {
        userId: 'ann',
        kind: 'monthly',
        provider: 'paystack',
        providerRef: 'SUB_1',
        activeUntil: later,
      },
    ])
    expect(await hasPlus(db, 'ann', now)).toBe(true)
  })

  it('makes a lifetime purchase last for life', async () => {
    const { paystack } = stubPaystack()
    const lifetime = data({ plan: null, metadata: { userId: 'ann', plan: 'lifetime' } })
    await paystackWebhook(db, signed(event('charge.success', lifetime)), now, paystack)
    expect(await db.select().from(entitlements)).toMatchObject([
      { kind: 'lifetime', providerRef: 'ref_1', activeUntil: null },
    ])
  })

  it('answers 200 to an event it does not act on and to a failed charge, and 400 to a bad body', async () => {
    const { paystack } = paystackWithSubscription()
    const send = (e: unknown) => paystackWebhook(db, signed(e), now, paystack)
    expect((await send(event('customer.identification.success', {}))).status).toBe(200)
    expect((await send(event('charge.success', data({ status: 'failed' })))).status).toBe(200)
    expect((await send(event('charge.success', { reference: 'x' }))).status).toBe(400)
    expect(await db.select().from(payments)).toEqual([])
  })

  it('records the payment with no user when the user was deleted before the webhook arrived', async () => {
    const { paystack } = paystackWithSubscription()
    const gone = data({ metadata: { userId: 'gone', plan: 'monthly' } })
    await paystackWebhook(db, signed(event('charge.success', gone)), now, paystack)
    expect(await db.select().from(payments)).toMatchObject([{ userId: null }])
    expect(await db.select().from(entitlements)).toEqual([])
  })

  it('asks Paystack to send a charge again when its subscription does not exist yet', async () => {
    const { paystack } = stubPaystack()
    await expect(
      paystackWebhook(db, signed(event('charge.success', data())), now, paystack),
    ).rejects.toThrow('no subscription yet')
    expect(await db.select().from(payments)).toEqual([])
  })
})

describe('verify on return', () => {
  const charge = (): PaystackCharge => ({
    reference: 'ref_1',
    amount: 39_900,
    currency: 'KES',
    customerCode: 'CUS_1',
    planCode: 'PLN_1',
    userId: 'ann',
    plan: 'monthly',
  })

  it('and the webhook together make one entitlement and one payment, in either order', async () => {
    const { paystack, transactions } = paystackWithSubscription()
    transactions.set('ref_1', charge())
    const hook = () => paystackWebhook(db, signed(event('charge.success', data())), now, paystack)

    expect(await confirmReturn(db, paystack, 'ref_1', now)).toBe(true)
    await hook()
    await db.execute(sql`truncate entitlements, payments restart identity cascade`)
    await hook()
    expect(await confirmReturn(db, paystack, 'ref_1', now)).toBe(true)
    await Promise.all([hook(), confirmReturn(db, paystack, 'ref_1', now)])

    expect(await db.select().from(entitlements)).toHaveLength(1)
    expect(await db.select().from(payments)).toHaveLength(1)
  })

  it('writes nothing for a transaction that did not succeed', async () => {
    const { paystack } = stubPaystack()
    expect(await confirmReturn(db, paystack, 'unknown', now)).toBe(false)
    expect(await db.select().from(payments)).toEqual([])
  })
})

describe('the subscription lifecycle', () => {
  const next = new Date('2026-05-10T12:00:00Z')
  const renewal = data({ reference: 'ref_2', metadata: null })
  const stub = paystackWithSubscription()
  const send = (type: string, object: unknown, at = now) =>
    paystackWebhook(db, signed(event(type, object)), at, stub.paystack)

  beforeEach(async () => {
    stub.subscriptions.set('CUS_1:PLN_1', {
      code: 'SUB_1',
      nextPaymentDate: later,
      emailToken: 'tok',
    })
    await send('charge.success', data())
  })

  it('moves activeUntil on the same entitlement for a renewal, and adds one payment, once', async () => {
    stub.subscriptions.set('CUS_1:PLN_1', {
      code: 'SUB_1',
      nextPaymentDate: next,
      emailToken: 'tok',
    })
    for (let i = 0; i < 2; i++) await send('charge.success', renewal, later)

    expect(await db.select().from(entitlements)).toMatchObject([
      { providerRef: 'SUB_1', activeUntil: next },
    ])
    const rows = await db.select().from(payments).orderBy(payments.id)
    expect(rows.map((p) => p.providerRef)).toEqual(['ref_1', 'ref_2'])
  })

  it('ignores a charge that names no checkout and no subscription of ours', async () => {
    await db.delete(entitlements)
    await send('charge.success', renewal)
    expect(await db.select().from(payments)).toHaveLength(1)
  })

  it('keeps Plus to the period end after a cancel, and ends it there', async () => {
    expect((await send('subscription.not_renew', { subscription_code: 'SUB_1' })).status).toBe(200)
    expect((await send('subscription.disable', { subscription_code: 'SUB_1' })).status).toBe(200)
    expect(await hasPlus(db, 'ann', new Date('2026-04-09T12:00:00Z'))).toBe(true)
    expect((await db.select().from(entitlements))[0]?.activeUntil).toEqual(later)
    expect(await hasPlus(db, 'ann', new Date('2026-04-10T12:00:01Z'))).toBe(false)
  })

  it('revokes Plus for a refund, and leaves a partial one alone', async () => {
    const refund = (amount: number) => ({
      status: 'processed',
      transaction_reference: 'ref_1',
      amount,
    })
    await send('refund.processed', refund(10_000))
    expect(await hasPlus(db, 'ann', now)).toBe(true)

    await send('refund.processed', refund(39_900))
    expect(await hasPlus(db, 'ann', now)).toBe(false)
    expect((await db.select().from(payments))[0]?.status).toBe('refunded')
  })

  it('revokes Plus for a chargeback', async () => {
    await send('charge.dispute.create', { transaction: { reference: 'ref_1' } })
    expect(await hasPlus(db, 'ann', now)).toBe(false)
    expect((await db.select().from(payments))[0]?.status).toBe('disputed')
  })

  it('revokes a lifetime purchase on a chargeback', async () => {
    const lifetime = data({
      reference: 'ref_9',
      plan: null,
      metadata: { userId: 'owner', plan: 'lifetime' },
    })
    await send('charge.success', lifetime)
    expect(await hasPlus(db, 'owner', later)).toBe(true)
    await send('charge.dispute.create', { transaction: { reference: 'ref_9' } })
    expect(await hasPlus(db, 'owner', later)).toBe(false)
  })
})

describe('the manage link and deleting an account', () => {
  const subscribed = async () => {
    const stub = paystackWithSubscription()
    await paystackWebhook(db, signed(event('charge.success', data())), now, stub.paystack)
    return stub
  }

  it('gives a Paystack subscriber Paystack’s manage page', async () => {
    const { paystack } = await subscribed()
    const providers = { stripe: stubStripe().stripe, paystack }
    expect(await billingPortal(db, providers, { userId: 'ann', now, origin })).toBe(
      'https://paystack.test/manage/SUB_1',
    )
  })

  it('cancels its subscription first', async () => {
    const { paystack, cancelled } = await subscribed()
    await cancelSubscriptionWith(db, { stripe: stubStripe().stripe, paystack }, 'ann', now)
    expect(cancelled).toEqual(['SUB_1'])
  })

  it('does not ask Paystack about a lifetime purchase', async () => {
    const { paystack, cancelled } = stubPaystack()
    await db.insert(entitlements).values({
      userId: 'ann',
      kind: 'lifetime',
      provider: 'paystack',
      providerRef: 'ref_1',
      activeUntil: null,
    })
    await cancelSubscriptionWith(db, { stripe: stubStripe().stripe, paystack }, 'ann', now)
    expect(cancelled).toEqual([])
  })

  it('throws when Paystack fails, and the user row is untouched', async () => {
    const { paystack } = await subscribed()
    const failing = {
      ...paystack,
      cancelSubscription: async () => {
        throw new Error('Paystack is down')
      },
    }
    await expect(
      cancelSubscriptionWith(db, { stripe: stubStripe().stripe, paystack: failing }, 'ann', now),
    ).rejects.toThrow('Paystack is down')
    expect(await db.select().from(user).where(eq(user.id, 'ann'))).toHaveLength(1)
  })
})
