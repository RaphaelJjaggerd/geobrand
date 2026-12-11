// Guests nobody has used for a while are deleted nightly (PRD §3.6). `jobs.ts` reads
// this file, so no `~/` imports.
import { and, eq, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { plays, user } from '../../shared/db/schema.ts'

type Db = PostgresJsDatabase<Record<string, unknown>>

const STALE_DAYS = 90

/**
 * Deletes every guest whose last play, or creation if they never played, is over 90 days
 * old. As for a deleted account, the foreign keys keep the plays and guesses and drop the
 * rest. A guest has no subscription to cancel first: buying needs an account (§3.7).
 */
export async function deleteStaleGuests(db: Db, now: Date) {
  const cutoff = new Date(now.getTime() - STALE_DAYS * 86_400_000).toISOString()
  const lastPlay = db
    .select({ at: sql`max(${plays.startedAt})` })
    .from(plays)
    .where(eq(plays.userId, user.id))
  await db
    .delete(user)
    .where(
      and(eq(user.isAnonymous, true), sql`coalesce((${lastPlay}), ${user.createdAt}) < ${cutoff}`),
    )
}
