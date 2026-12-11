/**
 * Cancels a running Stripe subscription before its account is deleted (PRD §3.6). Throwing
 * here keeps the account. Paystack's joins it in 6.4.
 */
import { db } from '~/shared/db/client'
import { runningSubscriptions } from '~/shared/db/plus'
import { now } from '~/shared/platform/clock'
import { stripeApi, type StripeApi } from '~/shared/platform/stripe'

type Db = ReturnType<typeof db>

export async function cancelSubscriptionWith(
  database: Db,
  stripe: StripeApi,
  userId: string,
  at: Date = now(),
) {
  // a subscription that already ended is not Stripe's to cancel again
  for (const ref of await runningSubscriptions(database, userId, at))
    await stripe.cancelSubscription(ref)
}

export const cancelSubscription = (userId: string) =>
  cancelSubscriptionWith(db(), stripeApi(), userId)
