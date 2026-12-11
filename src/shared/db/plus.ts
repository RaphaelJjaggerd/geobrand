// A user's Plus, from their entitlement rows.
import { eq } from 'drizzle-orm'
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
