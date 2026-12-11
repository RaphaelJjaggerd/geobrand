/**
 * Cancels a running Stripe or Paystack subscription before its account is deleted (PRD §3.6).
 * Throwing here keeps the account.
 */
import { db } from '~/shared/db/client'
import { runningSubscriptions } from '~/shared/db/plus'
import { now } from '~/shared/platform/clock'
import { paystackApi, type PaystackApi } from '~/shared/platform/paystack'
import { stripeApi, type StripeApi } from '~/shared/platform/stripe'

type Db = ReturnType<typeof db>

export async function cancelSubscriptionWith(
  database: Db,
  providers: { stripe: StripeApi; paystack: PaystackApi },
  userId: string,
  at: Date = now(),
) {
  // a subscription that already ended is not the provider's to cancel again
  for (const { provider, ref } of await runningSubscriptions(database, userId, at))
    await providers[provider].cancelSubscription(ref)
}

export const cancelSubscription = (userId: string) =>
  cancelSubscriptionWith(db(), { stripe: stripeApi(), paystack: paystackApi() }, userId)
