// A user's Plus, from their entitlement rows.
import { and, desc, eq, gt, like } from 'drizzle-orm'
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
 * The Stripe subscriptions a user has running (period not yet over), newest period first.
 * Ended ones, from a refund, a chargeback or a lapse, are not asked about again.
 */
export async function runningSubscriptions(
  db: PostgresJsDatabase<Record<string, unknown>>,
  userId: string,
  now: Date,
) {
  const rows = await db
    .select({ ref: entitlements.providerRef })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.userId, userId),
        eq(entitlements.provider, 'stripe'),
        like(entitlements.providerRef, 'sub_%'),
        gt(entitlements.activeUntil, now),
      ),
    )
    .orderBy(desc(entitlements.activeUntil))
  return rows.flatMap((row) => (row.ref ? [row.ref] : []))
}
