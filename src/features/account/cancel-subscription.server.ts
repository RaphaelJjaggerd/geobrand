/**
 * Cancels a running Stripe subscription before its account is deleted (PRD §3.6). Throwing
 * here keeps the account. Paystack's joins it in 6.4.
 */
import { and, eq, like } from 'drizzle-orm'

import { db } from '~/shared/db/client'
import { entitlements } from '~/shared/db/schema'
import { stripeApi, type StripeApi } from '~/shared/platform/stripe'

type Db = ReturnType<typeof db>

export async function cancelSubscriptionWith(database: Db, stripe: StripeApi, userId: string) {
  const subscriptions = await database
    .select({ ref: entitlements.providerRef })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.userId, userId),
        eq(entitlements.provider, 'stripe'),
        like(entitlements.providerRef, 'sub_%'),
      ),
    )
  for (const { ref } of subscriptions) if (ref) await stripe.cancelSubscription(ref)
}

export const cancelSubscription = (userId: string) =>
  cancelSubscriptionWith(db(), stripeApi(), userId)
