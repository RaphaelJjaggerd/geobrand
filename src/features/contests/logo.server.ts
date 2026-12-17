// A contest's partner logo, read from storage (PRD §3.15).
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { contests } from '~/shared/db/schema'
import type { Storage, Stored } from '~/shared/platform/storage'

/** The logo uploaded for this contest, or null when there is none to show. */
export async function serveContestLogo(
  db: PostgresJsDatabase<Record<string, unknown>>,
  store: Storage,
  id: number,
): Promise<Stored | null> {
  const [row] = await db
    .select({ logoKey: contests.logoKey })
    .from(contests)
    .where(eq(contests.id, id))
  if (!row?.logoKey) return null
  try {
    return await store.get(row.logoKey)
  } catch (error) {
    console.error(`contest logo: contest ${id} failed`, error)
    return null
  }
}
