// A price changed on the Settings screen against the Plus page's read (PRD §3.7).
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { createDb } from '~/shared/db/client'
import { auditLog, entitlements, settings, user } from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import { stubPaystack } from '~/shared/platform/paystack'
import { stubStripe } from '~/shared/platform/stripe'

import { startCheckout, STRIPE_PLANS } from '~/features/billing/checkout.server'
import {
  PAYSTACK_CHECKOUT_PLANS,
  startPaystackCheckout,
} from '~/features/billing/paystack-checkout.server'
import { plusPage } from '~/features/billing/plus.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const now = new Date('2026-03-10T12:00:00Z')
const dollarPlans = [
  { id: 'monthly', amount: 299 },
  { id: 'yearly', amount: 2400 },
  { id: 'lifetime', amount: 5000 },
]
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const ann = { userId: 'ann', now }

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, settings, entitlements restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
    { id: 'ann', name: 'Ann', email: 'ann@guest.invalid' },
  ])
  // the owner's Paystack flag is on, except in the tests that turn it off
  await db.insert(settings).values({
    id: 1,
    json: { round1Date: '2026-03-01', preview: false, flags: { paystack: true } },
  })
  clearSettingsCache()
})

/** Settings as saved by the owner, with the Paystack flag as given. */
const save = (paystack: boolean, prices = DEFAULT_SETTINGS.prices) =>
  adminActions.saveSettings(db, owner, {
    ...DEFAULT_SETTINGS,
    preview: false,
    flags: { ...DEFAULT_SETTINGS.flags, paystack },
    prices,
  })

describe('the Plus page read', () => {
  it("offers the spec's three prices before anyone has set any", async () => {
    expect(await plusPage(db, ann)).toEqual({
      plus: false,
      onSale: true,
      manage: false,
      practicePerDay: 3,
      archiveDays: 7,
      paystack: true,
      provider: 'stripe',
      offers: {
        stripe: { currency: 'USD', plans: dollarPlans },
        paystack: { currency: 'USD', plans: dollarPlans },
      },
    })
  })

  it('returns a price changed in Settings on the next read, and the change is audited', async () => {
    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, monthly: { USD: 399 } },
    })

    expect((await plusPage(db, ann)).offers.stripe.plans[0]).toEqual({ id: 'monthly', amount: 399 })
    const [row] = await db.select().from(auditLog)
    expect(row).toMatchObject({
      action: 'settings.save',
      after: { prices: { monthly: { USD: 399 } } },
    })
  })

  it('leaves out a plan whose price is not set', async () => {
    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, lifetime: {} },
    })

    expect((await plusPage(db, ann)).offers.stripe.plans.map((p) => p.id)).toEqual([
      'monthly',
      'yearly',
    ])
  })

  it('says Plus is on for a player with an entitlement', async () => {
    await db.insert(entitlements).values({
      userId: 'ann',
      kind: 'lifetime',
      provider: 'admin',
      activeUntil: null,
    })

    expect((await plusPage(db, ann)).plus).toBe(true)
  })

  it.each([
    ['KE', 'paystack'],
    ['NG', 'paystack'],
    ['GH', 'paystack'],
    ['ZA', 'paystack'],
    ['US', 'stripe'],
    [null, 'stripe'],
  ] as const)('shows a player in %s the %s plans first', async (country, provider) => {
    expect((await plusPage(db, ann, country)).provider).toBe(provider)
  })

  it('charges Kenya in shillings once every plan has a price in them, and in dollars until then', async () => {
    const kes = { monthly: { USD: 299, KES: 39_900 }, yearly: { USD: 2400, KES: 320_000 } }
    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, ...kes },
    })
    expect((await plusPage(db, ann, 'KE')).offers.paystack.currency).toBe('USD')

    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, ...kes, lifetime: { USD: 5000, KES: 650_000 } },
    })
    const kenya = await plusPage(db, ann, 'KE')
    expect(kenya.offers.paystack).toEqual({
      currency: 'KES',
      plans: [
        { id: 'monthly', amount: 39_900 },
        { id: 'yearly', amount: 320_000 },
        { id: 'lifetime', amount: 650_000 },
      ],
    })
    // Stripe stays in dollars, and so does a player outside Kenya who switches to Paystack
    expect(kenya.offers.stripe.currency).toBe('USD')
    expect((await plusPage(db, ann, 'NG')).offers.paystack.currency).toBe('USD')
  })

  it('offers no M-Pesa pass anywhere on the page, even with pass prices set, and checkout refuses each', async () => {
    await save(true, {
      ...DEFAULT_SETTINGS.prices,
      pass30: { KES: 50_000 },
      pass365: { KES: 400_000 },
    })
    const page = await plusPage(db, ann, 'KE')
    for (const offer of Object.values(page.offers))
      expect(offer.plans.map((p) => p.id)).toEqual(['monthly', 'yearly', 'lifetime'])
    expect(STRIPE_PLANS).not.toContain('pass30')
    expect(PAYSTACK_CHECKOUT_PLANS).not.toContain('pass365')

    // and the checkout functions themselves refuse them, for a Kenyan with the prices set
    const origin = 'https://geobrand.test'
    for (const pass of ['pass30', 'pass365'] as const) {
      await expect(
        startCheckout(db, stubStripe().stripe, { userId: 'ann', now, plan: pass as never, origin }),
      ).rejects.toThrow('not on sale')
      await expect(
        startPaystackCheckout(db, stubPaystack().paystack, {
          userId: 'ann',
          now,
          plan: pass as never,
          currency: 'KES',
          origin,
        }),
      ).rejects.toThrow('not on sale')
    }
  })

  it('with the Paystack flag off offers Stripe only, in KE too, and Paystack checkout refuses', async () => {
    await save(false)
    const page = await plusPage(db, ann, 'KE')
    expect(page).toMatchObject({ paystack: false, provider: 'stripe' })
    await expect(
      startPaystackCheckout(db, stubPaystack().paystack, {
        userId: 'ann',
        now,
        plan: 'monthly',
        currency: 'USD',
        origin: 'https://geobrand.test',
      }),
    ).rejects.toThrow('Paystack is not on')

    await save(true)
    expect(await plusPage(db, ann, 'KE')).toMatchObject({ paystack: true, provider: 'paystack' })
  })

  it.each([
    ['a price of zero', { USD: 0 }],
    ['half a cent', { USD: 2.5 }],
  ])('refuses %s in Settings', async (_, monthly) => {
    await expect(
      adminActions.saveSettings(db, owner, {
        ...DEFAULT_SETTINGS,
        prices: { ...DEFAULT_SETTINGS.prices, monthly },
      }),
    ).rejects.toThrow()
  })
})
