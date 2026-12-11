// Starting a Paystack checkout (PRD §3.7): the amount is read from the price settings, the
// same setting the plans page shows. A subscription needs a plan for its amount, found by
// name or created; a lifetime purchase is a one-off charge.
import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { CURRENCIES } from '~/core/settings'
import { hasPlus } from '~/shared/db/plus'
import { user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'
import type { PaystackApi } from '~/shared/platform/paystack'

import { ensurePlan } from './paystack-setup.server'

type Db = PostgresJsDatabase<Record<string, unknown>>

export const PAYSTACK_CHECKOUT_PLANS = ['monthly', 'yearly', 'lifetime'] as const
/** USD is Stripe's price; Paystack charges in the currencies of its four countries. */
export const PAYSTACK_CURRENCIES = CURRENCIES

/** The address to send the player to. `origin` is this app's own, e.g. https://example.com. */
export async function startPaystackCheckout(
  db: Db,
  paystack: PaystackApi,
  {
    userId,
    now,
    plan,
    currency,
    origin,
  }: {
    userId: string
    now: Date
    plan: (typeof PAYSTACK_CHECKOUT_PLANS)[number]
    currency: (typeof PAYSTACK_CURRENCIES)[number]
    origin: string
  },
) {
  const [who] = await db
    .select({ guest: user.isAnonymous, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
  // a purchase is never tied to a guest session that could be lost
  if (!who || who.guest) throw new Error('Create an account first')
  if (await hasPlus(db, userId, now)) throw new Error('Plus is already on')

  const amount = (await readSettings(db)).prices[plan][currency]
  if (amount === undefined) throw new Error('That plan is not on sale')

  return paystack.initialize({
    email: who.email,
    amount,
    currency,
    reference: randomUUID(),
    callbackUrl: `${origin}/api/paystack/return`,
    metadata: { userId, plan },
    // a price change makes a new plan, so a running subscription keeps the one it began on
    ...(plan !== 'lifetime' && { plan: (await ensurePlan(paystack, plan, currency, amount)).code }),
  })
}
