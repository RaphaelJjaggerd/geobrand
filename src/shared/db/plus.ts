// A user's Plus, from their entitlement rows.
import { and, desc, eq, gt, isNull, like, or } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { isPlus } from '../../core/plus.ts'
import { entitlements } from './schema.ts'

export async function hasPlus(
  db: PostgresJsDatabase<Record<string, unknown>>,
  userId: string,
  now: Date,
) {
  const rows = await db
    .select({ activeUntil: entitlements.activeUntil })
    .from(entitlements)
    .where(eq(entitlements.userId, userId))
  return isPlus(rows, now)
}

/**
 * The subscriptions a user has that can still charge them, newest period first. A Stripe one
 * runs until `customer.subscription.deleted` marks it ended, whatever `activeUntil` says: a
 * refund, a chargeback or a card that keeps failing ends Plus and leaves it running. A
 * Paystack one has no end event handled yet (6.4), so it runs while its period does.
 */
export async function runningSubscriptions(
  db: PostgresJsDatabase<Record<string, unknown>>,
  userId: string,
  now: Date,
) {
  const rows = await db
    .select({ provider: entitlements.provider, ref: entitlements.providerRef })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.userId, userId),
        // Stripe's subscription ids start `sub_`, Paystack's `SUB_`; a one-off's ref is neither
        or(
          and(
            eq(entitlements.provider, 'stripe'),
            like(entitlements.providerRef, 'sub\\_%'),
            isNull(entitlements.subscriptionEndedAt),
          ),
          and(
            eq(entitlements.provider, 'paystack'),
            like(entitlements.providerRef, 'SUB\\_%'),
            gt(entitlements.activeUntil, now),
          ),
        ),
      ),
    )
    .orderBy(desc(entitlements.activeUntil))
  return rows.flatMap((row) =>
    row.ref && row.provider !== 'admin' ? [{ provider: row.provider, ref: row.ref }] : [],
  )
}
