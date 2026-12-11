// Starting a Stripe checkout (PRD §3.7): the amount is read from the price settings, the
// same setting the plans page shows, and sent inline, so no Stripe price has to exist.
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { hasPlus } from '~/shared/db/plus'
import { user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'

import type { StripeApi } from './stripe'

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
