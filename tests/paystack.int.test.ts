// Paystack checkout, webhook and verify on return (PRD §3.7), with Paystack stubbed and the
// webhook signed with a test secret.
import { createHmac } from 'node:crypto'

import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { cancelSubscriptionWith } from '~/features/account/cancel-subscription.server'
import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { billingPortal } from '~/features/billing/checkout.server'
import { startPaystackCheckout } from '~/features/billing/paystack-checkout.server'
import { setupPaystack } from '~/features/billing/paystack-setup.server'
import { PAYSTACK_CURRENCIES } from '~/features/billing/paystack-setup.server'
import { confirmReturn, paystackWebhook } from '~/features/billing/paystack-webhook.server'
import { createDb } from '~/shared/db/client'
import { hasPlus, runningSubscriptions } from '~/shared/db/plus'
import { entitlements, payments, settings, user } from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import {
  parseCharge,
  paystackApi,
  stubPaystack,
  type PaystackCharge,
} from '~/shared/platform/paystack'
import { stubStripe } from '~/shared/platform/stripe'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

// the new header is signed with the webhook secret, the legacy one with the secret key
const SECRET = 'whsec_test_only'
const SECRET_KEY = 'sk_test_only'
process.env.PAYSTACK_WEBHOOK_SECRET = SECRET
process.env.PAYSTACK_SECRET_KEY = SECRET_KEY

const now = new Date('2026-03-10T12:00:00Z')
const later = new Date('2026-04-10T12:00:00Z')
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const origin = 'https://geobrand.test'

const KES_PRICES = {
  ...DEFAULT_SETTINGS.prices,
  monthly: { USD: 299, KES: 39_900 },
  yearly: { USD: 2400 },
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
  // the owner's Paystack flag is on, as it is once the keys are in
  await db.insert(settings).values({
    id: 1,
    json: { round1Date: '2026-03-01', preview: false, flags: { paystack: true } },
  })
  clearSettingsCache()
})

const savePrices = (prices: typeof KES_PRICES) =>
  adminActions.saveSettings(db, owner, {
    ...DEFAULT_SETTINGS,
    preview: false,
    flags: { ...DEFAULT_SETTINGS.flags, paystack: true },
    prices,
  })

/** Paystack's `data` for a successful transaction. */
const data = (over: Record<string, unknown> = {}) => ({
  status: 'success',
  reference: 'ref_1',
  amount: 39_900,
  currency: 'KES',
  customer: { id: 7, customer_code: 'CUS_1' },
  plan: { plan_code: 'PLN_1' },
  // initialize takes the metadata as a stringified JSON object, so that is what comes back
  metadata: JSON.stringify({ userId: 'ann', plan: 'monthly' }),
  ...over,
})

const event = (type: string, object: unknown) => ({ event: type, data: object })

/** Paystack's `Paystack-Signature`: `t=<seconds>,v1=<key id>:<HMAC-SHA512 of "t.body">`. */
function signed(body: unknown, secret = SECRET, at = now) {
  const text = JSON.stringify(body)
  const t = Math.floor(at.getTime() / 1000)
  const mac = createHmac('sha512', secret).update(`${t}.${text}`).digest('hex')
  return new Request('https://geobrand.test/api/paystack/webhook', {
    method: 'POST',
    headers: { 'paystack-signature': `t=${t},v1=whk_1:${mac}` },
    body: text,
  })
}

/** The legacy header: HMAC-SHA512 of the body under the secret key. */
function signedLegacy(body: unknown, secret = SECRET_KEY) {
  const text = JSON.stringify(body)
  return new Request('https://geobrand.test/api/paystack/webhook', {
    method: 'POST',
    headers: { 'x-paystack-signature': createHmac('sha512', secret).update(text).digest('hex') },
    body: text,
  })
}

const subscription = (nextPaymentDate: Date) => ({
  code: 'SUB_1',
  nextPaymentDate,
  emailToken: 'tok',
  status: 'active',
})

/** A stub holding the subscription that a first charge of `data()` starts. */
function paystackWithSubscription(nextPaymentDate = later) {
  const stub = stubPaystack()
  stub.subscriptions.set('7:PLN_1', subscription(nextPaymentDate))
  return stub
}

describe('the setup command', () => {
  it('makes each subscription plan once, however many times it runs', async () => {
    const { paystack, created } = stubPaystack()
    expect(await setupPaystack(paystack, KES_PRICES)).toBe(3)
    expect(await setupPaystack(paystack, KES_PRICES)).toBe(0)
    expect(created).toEqual([
      { name: 'plus-monthly-KES-39900', amount: 39_900, currency: 'KES', interval: 'monthly' },
      { name: 'plus-monthly-USD-299', amount: 299, currency: 'USD', interval: 'monthly' },
      { name: 'plus-yearly-USD-2400', amount: 2400, currency: 'USD', interval: 'annually' },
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
  it('answers 401 to a wrong secret and a missing signature, and writes nothing', async () => {
    const { paystack } = paystackWithSubscription()
    const body = event('charge.success', data())
    const none = new Request('https://geobrand.test/x', { method: 'POST', body: '{}' })
    const stale = signed(body, SECRET, new Date(now.getTime() - 301_000))
    // the legacy header is signed with the secret key, never with the webhook secret
    const legacyWrong = signedLegacy(body, SECRET)
    for (const request of [signed(body, 'other'), none, stale, legacyWrong])
      expect((await paystackWebhook(db, request, now, paystack)).status).toBe(401)
    expect(await db.select().from(payments)).toEqual([])
    expect(await db.select().from(entitlements)).toEqual([])
  })

  /** Runs `work` with the two secret variables set as given ('' is how a host's env editor holds "unset"). */
  async function withSecrets(
    webhookSecret: string | undefined,
    secretKey: string | undefined,
    work: () => Promise<void>,
  ) {
    const before = [process.env.PAYSTACK_WEBHOOK_SECRET, process.env.PAYSTACK_SECRET_KEY]
    const put = (name: string, value: string | undefined) =>
      value === undefined ? delete process.env[name] : (process.env[name] = value)
    put('PAYSTACK_WEBHOOK_SECRET', webhookSecret)
    put('PAYSTACK_SECRET_KEY', secretKey)
    try {
      await work()
    } finally {
      put('PAYSTACK_WEBHOOK_SECRET', before[0])
      put('PAYSTACK_SECRET_KEY', before[1])
    }
  }

  it('refuses a legacy signature made under the empty key while the webhook secret is real', async () => {
    const { paystack } = paystackWithSubscription()
    const body = event('charge.success', data())
    await withSecrets(SECRET, '', async () => {
      const response = await paystackWebhook(db, signedLegacy(body, ''), now, paystack)
      expect(response.status).toBe(401)
    })
    expect(await db.select().from(entitlements)).toEqual([])
  })

  it('refuses a timed signature made under the empty key while the secret key is real', async () => {
    const { paystack } = paystackWithSubscription()
    const body = event('charge.success', data())
    await withSecrets('', SECRET_KEY, async () => {
      const response = await paystackWebhook(db, signed(body, ''), now, paystack)
      expect(response.status).toBe(401)
    })
    expect(await db.select().from(entitlements)).toEqual([])
  })

  it('answers 503 when both secrets are empty', async () => {
    const { paystack } = paystackWithSubscription()
    await withSecrets('', '', async () => {
      const response = await paystackWebhook(
        db,
        signed(event('charge.success', data()), ''),
        now,
        paystack,
      )
      expect(response.status).toBe(503)
    })
  })

  it('takes an event carrying both headers on the legacy one when only the secret key is set, and on the timed one when the webhook secret is set', async () => {
    const body = event('charge.success', data())
    const both = (timedSecret: string, legacySecret: string) => {
      const text = JSON.stringify(body)
      const timed = signed(body, timedSecret).headers.get('paystack-signature')!
      const legacy = signedLegacy(body, legacySecret).headers.get('x-paystack-signature')!
      return new Request('https://geobrand.test/api/paystack/webhook', {
        method: 'POST',
        headers: { 'paystack-signature': timed, 'x-paystack-signature': legacy },
        body: text,
      })
    }
    // only the secret key: the timed header cannot be checked, the legacy one is good
    await withSecrets(undefined, SECRET_KEY, async () => {
      const { paystack } = paystackWithSubscription()
      const response = await paystackWebhook(db, both('anything', SECRET_KEY), now, paystack)
      expect(response.status).toBe(200)
    })
    // the webhook secret is set: the timed header is good, the legacy one is not looked at
    await withSecrets(SECRET, SECRET_KEY, async () => {
      const { paystack } = paystackWithSubscription()
      const response = await paystackWebhook(db, both(SECRET, 'unrelated'), now, paystack)
      expect(response.status).toBe(200)
    })
  })

  it('accepts the new signature inside 300 seconds, and the legacy one signed with the secret key', async () => {
    const { paystack } = paystackWithSubscription()
    const body = event('charge.success', data())
    const fresh = signed(body, SECRET, new Date(now.getTime() - 299_000))
    expect((await paystackWebhook(db, fresh, now, paystack)).status).toBe(200)
    expect((await paystackWebhook(db, signedLegacy(body), now, paystack)).status).toBe(200)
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
    const lifetime = data({
      plan: null,
      metadata: JSON.stringify({ userId: 'ann', plan: 'lifetime' }),
    })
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
    const gone = data({ metadata: JSON.stringify({ userId: 'gone', plan: 'monthly' }) })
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

describe('what Paystack documents', () => {
  /** The verify response's shape: `plan` null, an empty `plan_object`, metadata as a string. */
  const verified = () => ({
    status: 'success',
    reference: 'ref_1',
    amount: 39_900,
    currency: 'KES',
    customer: { id: 7, customer_code: 'CUS_1' },
    plan: null,
    plan_object: {},
    metadata: JSON.stringify({ userId: 'ann', plan: 'monthly' }),
  })

  it('makes a monthly entitlement that ends, not a lifetime one, from a verify response that names no plan', async () => {
    const stub = stubPaystack()
    // no plan code to go by: the subscription is the customer's one at the charge's amount
    stub.subscriptions.set('7:39900', subscription(later))
    stub.transactions.set('ref_1', parseCharge(verified())!)
    await confirmReturn(db, stub.paystack, 'ref_1', now)
    expect(await db.select().from(entitlements)).toMatchObject([
      { kind: 'monthly', providerRef: 'SUB_1', activeUntil: later },
    ])
  })

  it('never writes a monthly or yearly entitlement with no end: with no subscription found it asks for the charge again', async () => {
    const { paystack } = stubPaystack()
    await expect(
      paystackWebhook(db, signed(event('charge.success', verified())), now, paystack),
    ).rejects.toThrow('no subscription yet')
    expect(await db.select().from(entitlements)).toEqual([])
  })

  it('reads metadata sent as an object as well as a string', async () => {
    const { paystack } = paystackWithSubscription()
    const object = data({ metadata: { userId: 'ann', plan: 'monthly' } })
    await paystackWebhook(db, signed(event('charge.success', object)), now, paystack)
    expect(await db.select().from(entitlements)).toHaveLength(1)
  })

  it('finds a subscription by the customer number, not the customer code', async () => {
    const { paystack, subscriptions } = paystackWithSubscription()
    expect(subscriptions.has('7:PLN_1')).toBe(true)
    expect(await paystack.subscriptionOf(7, { planCode: 'PLN_1', amount: 1 })).not.toBeNull()
    expect(await paystack.subscriptionOf(0, { planCode: 'PLN_1', amount: 1 })).toBeNull()
  })

  it('has the real client list by the integer customer id, skip cancelled and complete ones, and match by plan code, else by amount', async () => {
    const item = (code: string, status: string, plan: string, amount: number) => ({
      subscription_code: code,
      status,
      amount,
      email_token: `tok_${code}`,
      next_payment_date: '2026-04-10T12:00:00.000Z',
      plan: { plan_code: plan },
    })
    const listed = [
      item('SUB_old', 'cancelled', 'PLN_1', 39_900),
      item('SUB_done', 'complete', 'PLN_1', 39_900),
      item('SUB_other', 'active', 'PLN_2', 299),
      item('SUB_ok', 'active', 'PLN_1', 39_900),
    ]
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url)
      return new Response(JSON.stringify({ status: true, data: listed }))
    })
    try {
      const real = paystackApi()
      const byCode = await real.subscriptionOf(7, { planCode: 'PLN_1', amount: 1 })
      expect(byCode).toMatchObject({ code: 'SUB_ok', emailToken: 'tok_SUB_ok', status: 'active' })
      expect(byCode?.nextPaymentDate).toEqual(later)
      expect((await real.subscriptionOf(7, { planCode: null, amount: 299 }))?.code).toBe(
        'SUB_other',
      )
      expect(await real.subscriptionOf(7, { planCode: 'PLN_9', amount: 1 })).toBeNull()
      // the filter is the customer's number, never the customer code
      expect(new URL(asked[0]!).searchParams.get('customer')).toBe('7')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('offers Paystack in KES and USD only, and sets up plans for both', async () => {
    const { paystack, created } = stubPaystack()
    const prices = { ...KES_PRICES, monthly: { USD: 299, KES: 39_900, NGN: 500_000 } }
    expect(await setupPaystack(paystack, prices)).toBe(3)
    expect(created.map((c) => c.currency).sort()).toEqual(['KES', 'USD', 'USD'])
    expect(PAYSTACK_CURRENCIES).toEqual(['KES', 'USD'])
  })
})

describe('verify on return', () => {
  const charge = (): PaystackCharge => ({
    reference: 'ref_1',
    amount: 39_900,
    currency: 'KES',
    customerCode: 'CUS_1',
    customerId: 7,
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
    paystackWebhook(db, signed(event(type, object), SECRET, at), at, stub.paystack)

  beforeEach(async () => {
    stub.subscriptions.set('7:PLN_1', subscription(later))
    await send('charge.success', data())
  })

  it('moves activeUntil on the same entitlement for a renewal, and adds one payment, once', async () => {
    stub.subscriptions.set('7:PLN_1', subscription(next))
    for (let i = 0; i < 2; i++) await send('charge.success', renewal, later)

    expect(await db.select().from(entitlements)).toMatchObject([
      { providerRef: 'SUB_1', activeUntil: next },
    ])
    const rows = await db.select().from(payments).orderBy(payments.id)
    expect(rows.map((p) => p.providerRef)).toEqual(['ref_1', 'ref_2'])
  })

  it('does not add a payment or move activeUntil for a replayed renewal whose next payment date has since changed', async () => {
    stub.subscriptions.set('7:PLN_1', subscription(next))
    await send('charge.success', renewal, later)
    // Paystack sends ref_2 again after the date has moved on again
    stub.subscriptions.set('7:PLN_1', subscription(new Date('2026-06-10T12:00:00Z')))
    await send('charge.success', renewal, later)
    expect(await db.select().from(entitlements)).toMatchObject([{ activeUntil: next }])
    expect(await db.select().from(payments)).toHaveLength(2)
  })

  it('ignores a charge that names no checkout and no subscription of ours', async () => {
    await db.delete(entitlements)
    await send('charge.success', renewal)
    expect(await db.select().from(payments)).toHaveLength(1)
  })

  it('leaves a subscription running after not_renew, and ends it on disable, with Plus kept to the period end', async () => {
    expect(await runningSubscriptions(db, 'ann')).toEqual([{ provider: 'paystack', ref: 'SUB_1' }])
    expect((await send('subscription.not_renew', { subscription_code: 'SUB_1' })).status).toBe(200)
    // it can still be turned back on at Paystack, so it has not ended
    expect((await db.select().from(entitlements))[0]?.subscriptionEndedAt).toBeNull()
    expect(await runningSubscriptions(db, 'ann')).toEqual([{ provider: 'paystack', ref: 'SUB_1' }])
    const providers = { stripe: stubStripe().stripe, paystack: stub.paystack }
    expect(await billingPortal(db, providers, { userId: 'ann', origin })).toBe(
      'https://paystack.test/manage/SUB_1',
    )
    await cancelSubscriptionWith(db, providers, 'ann')
    expect(stub.cancelled).toEqual(['SUB_1'])

    expect((await send('subscription.disable', { subscription_code: 'SUB_1' })).status).toBe(200)
    expect(await hasPlus(db, 'ann', new Date('2026-04-09T12:00:00Z'))).toBe(true)
    const [row] = await db.select().from(entitlements)
    expect(row?.activeUntil).toEqual(later)
    expect(row?.subscriptionEndedAt).toEqual(now)
    expect(await runningSubscriptions(db, 'ann')).toEqual([])
    expect(await hasPlus(db, 'ann', new Date('2026-04-10T12:00:01Z'))).toBe(false)
  })

  it('does not let a subscriber whose Plus lapsed buy a second subscription, until the subscription is ended', async () => {
    const lapsed = new Date('2026-06-01T00:00:00Z')
    await savePrices(KES_PRICES)
    const buy = () =>
      startPaystackCheckout(db, stub.paystack, {
        userId: 'ann',
        now: lapsed,
        plan: 'monthly',
        currency: 'KES',
        origin,
      })
    await expect(buy()).rejects.toThrow('already have a subscription')
    await send('subscription.disable', { subscription_code: 'SUB_1' })
    await expect(buy()).resolves.toHaveProperty('url')
  })

  it('revokes Plus for a refund, and leaves a partial one alone', async () => {
    // the documented refund webhook sends the amount as a string
    const refund = (amount: number) => ({
      status: 'processed',
      transaction_reference: 'ref_1',
      amount: String(amount),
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
      metadata: JSON.stringify({ userId: 'owner', plan: 'lifetime' }),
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
    expect(await billingPortal(db, providers, { userId: 'ann', origin })).toBe(
      'https://paystack.test/manage/SUB_1',
    )
  })

  it('cancels its subscription first', async () => {
    const { paystack, cancelled } = await subscribed()
    await cancelSubscriptionWith(db, { stripe: stubStripe().stripe, paystack }, 'ann')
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
    await cancelSubscriptionWith(db, { stripe: stubStripe().stripe, paystack }, 'ann')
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
      cancelSubscriptionWith(db, { stripe: stubStripe().stripe, paystack: failing }, 'ann'),
    ).rejects.toThrow('Paystack is down')
    expect(await db.select().from(user).where(eq(user.id, 'ann'))).toHaveLength(1)
  })
})
