// Starting a Stripe checkout (PRD §3.7): the amount is read from the price settings, the
// same setting the plans page shows, and sent inline, so no Stripe price has to exist.
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { PREVIEW_NO_SALES } from '~/core/preview'
import { hasPlus, runningSubscriptions } from '~/shared/db/plus'
import { user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'

import type { PaystackApi } from '~/shared/platform/paystack'
import type { StripeApi } from '~/shared/platform/stripe'

type Db = PostgresJsDatabase<Record<string, unknown>>

export const STRIPE_PLANS = ['monthly', 'yearly', 'lifetime'] as const
export type StripePlan = (typeof STRIPE_PLANS)[number]

const shape = {
  monthly: { mode: 'subscription', interval: 'month' },
  yearly: { mode: 'subscription', interval: 'year' },
  lifetime: { mode: 'payment' },
} as const

/** The address to send the player to. `origin` is this app's own, e.g. https://example.com. */
export async function startCheckout(
  db: Db,
  stripe: StripeApi,
  { userId, now, plan, origin }: { userId: string; now: Date; plan: StripePlan; origin: string },
) {
  // a pass (M-Pesa is parked) is refused whoever calls
  if (!(STRIPE_PLANS as readonly string[]).includes(plan))
    throw new Error('That plan is not on sale')
  if ((await readSettings(db)).preview) throw new Error(PREVIEW_NO_SALES)
  const [who] = await db.select({ guest: user.isAnonymous }).from(user).where(eq(user.id, userId))
  // a purchase is never tied to a guest session that could be lost
  if (!who || who.guest) throw new Error('Create an account first')
  if (await hasPlus(db, userId, now)) throw new Error('Plus is already on')
  // a subscription that Stripe has not ended can still charge them, with Plus lapsed or not:
  // a second purchase, lifetime too, would be paid twice
  if ((await runningSubscriptions(db, userId)).length)
    throw new Error('You already have a subscription. Manage it from the Plus page')

  const amount = (await readSettings(db)).prices[plan].USD
  if (amount === undefined) throw new Error('That plan is not on sale')

  return stripe.createCheckout({
    ...shape[plan],
    amount,
    userId,
    plan,
    successUrl: `${origin}/plus`,
    cancelUrl: `${origin}/plus`,
  })
}

/** The running subscription of a user, if they have one: the newest period. */
export async function subscriptionOf(db: Db, userId: string) {
  return (await runningSubscriptions(db, userId))[0] ?? null
}

/** The provider's page for managing a subscription (PRD §3.7), or null for a player with none. */
export async function billingPortal(
  db: Db,
  providers: { stripe: StripeApi; paystack: PaystackApi },
  { userId, origin }: { userId: string; origin: string },
) {
  const running = await subscriptionOf(db, userId)
  if (!running) return null
  return running.provider === 'stripe'
    ? providers.stripe.portalUrl(running.ref, `${origin}/plus`)
    : providers.paystack.manageLink(running.ref)
}
