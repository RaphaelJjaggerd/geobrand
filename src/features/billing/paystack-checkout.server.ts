// Starting a Paystack checkout (PRD §3.7): the amount is read from the price settings, the
// same setting the plans page shows. A subscription needs a plan for its amount, found by
// name or created; a lifetime purchase is a one-off charge.
import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { PREVIEW_NO_SALES } from '~/core/preview'
import { hasPlus, runningSubscriptions } from '~/shared/db/plus'
import { user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'
import type { PaystackApi } from '~/shared/platform/paystack'

import { ensurePlan, PAYSTACK_CURRENCIES } from './paystack-setup.server'

type Db = PostgresJsDatabase<Record<string, unknown>>

export const PAYSTACK_CHECKOUT_PLANS = ['monthly', 'yearly', 'lifetime'] as const
export { PAYSTACK_CURRENCIES }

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
  const { flags, preview } = await readSettings(db)
  if (preview) throw new Error(PREVIEW_NO_SALES)
  if (!flags.paystack) throw new Error('Paystack is not on')
  // the server function checks this too; a pass (M-Pesa is parked) is refused whoever calls
  if (!(PAYSTACK_CHECKOUT_PLANS as readonly string[]).includes(plan))
    throw new Error('That plan is not on sale')
  const [who] = await db
    .select({ guest: user.isAnonymous, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
  // a purchase is never tied to a guest session that could be lost
  if (!who || who.guest) throw new Error('Create an account first')
  if (await hasPlus(db, userId, now)) throw new Error('Plus is already on')
  // a subscription not yet ended can still charge them: a second purchase would be paid twice
  if ((await runningSubscriptions(db, userId)).length)
    throw new Error('You already have a subscription. Manage it from the Plus page')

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
