// Starting a Stripe checkout (PRD §3.7): the amount is read from the price settings, the
// same setting the plans page shows, and sent inline, so no Stripe price has to exist.
import { and, eq, like } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { hasPlus } from '~/shared/db/plus'
import { entitlements, user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'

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
  const [who] = await db.select({ guest: user.isAnonymous }).from(user).where(eq(user.id, userId))
  // a purchase is never tied to a guest session that could be lost
  if (!who || who.guest) throw new Error('Create an account first')
  if (await hasPlus(db, userId, now)) throw new Error('Plus is already on')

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

/** The running Stripe subscription of a user, if they have one. */
export async function subscriptionOf(db: Db, userId: string) {
  const [row] = await db
    .select({ ref: entitlements.providerRef })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.userId, userId),
        eq(entitlements.provider, 'stripe'),
        like(entitlements.providerRef, 'sub_%'),
      ),
    )
  return row?.ref ?? null
}

/** Stripe's page for managing a subscription (PRD §3.7), or null for a player with none. */
export async function billingPortal(
  db: Db,
  stripe: StripeApi,
  { userId, origin }: { userId: string; origin: string },
) {
  const ref = await subscriptionOf(db, userId)
  return ref ? stripe.portalUrl(ref, `${origin}/plus`) : null
}
