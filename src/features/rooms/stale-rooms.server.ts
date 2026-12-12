// The nightly close step (PRD §3.10): a room still open a day after it was made is closed,
// because a service restart lost it or its "closed" post failed. `jobs.ts` reads this file,
// so no `~/` imports.
import { and, isNull, lt } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { rooms } from '../../shared/db/schema.ts'
import type { ServiceCalls } from './service-calls.server.ts'

type Db = PostgresJsDatabase<Record<string, unknown>>

/** Closes every room open for more than a day, and tells the service to drop it. Returns how many. */
export async function closeStaleRooms(db: Db, now: Date, service: ServiceCalls) {
  const cutoff = new Date(now.getTime() - 86_400_000)
  const closed = await db
    .update(rooms)
    .set({ closedAt: now })
    .where(and(isNull(rooms.closedAt), lt(rooms.createdAt, cutoff)))
    .returning({ id: rooms.id })
  // best effort: a service that lost the room has nothing to drop
  for (const { id } of closed) await service.close(id)
  return closed.length
}
