// A user's Plus, from their entitlement rows.
import { and, desc, eq, gt, like, or } from 'drizzle-orm'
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
 * The Stripe and Paystack subscriptions a user has running (period not yet over), newest
 * period first. Ended ones, from a refund, a chargeback or a lapse, are not asked about again.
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
          and(eq(entitlements.provider, 'stripe'), like(entitlements.providerRef, 'sub\\_%')),
          and(eq(entitlements.provider, 'paystack'), like(entitlements.providerRef, 'SUB\\_%')),
        ),
        gt(entitlements.activeUntil, now),
      ),
    )
    .orderBy(desc(entitlements.activeUntil))
  return rows.flatMap((row) =>
    row.ref && row.provider !== 'admin' ? [{ provider: row.provider, ref: row.ref }] : [],
  )
}
