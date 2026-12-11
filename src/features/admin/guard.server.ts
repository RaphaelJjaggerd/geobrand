// The admin guard and the one writer of audited changes (PRD §3.9).
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { auditLog, type Json } from '~/shared/db/schema'

export type Db = PostgresJsDatabase<Record<string, unknown>>
export type AdminCaller = { userId: string; role: string; now: Date }

/** Refuses anyone who is not an admin. Guests and players have the role `user`. */
export function requireAdmin(caller: AdminCaller) {
  if (caller.role !== 'admin') throw new Error('Not allowed')
}

/** A search term for `ilike`: `%` and `_` in it are letters, not wildcards. */
export const literal = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`)

type Change<T> = {
  action: string
  /** What was changed, as `<thing> <id>`. Read after `write` runs, so a getter can name a new row. */
  target: string
  /** Reads the state of what the change touches. Called before and after `write`. */
  read: (tx: Db) => Promise<Json>
  write: (tx: Db) => Promise<T>
}

/**
 * Runs an admin's change and records it in the same transaction, with the state
 * before and after. If the change fails, no row is written.
 */
export async function audited<T>(db: Db, caller: AdminCaller, change: Change<T>) {
  requireAdmin(caller)
  return db.transaction(async (tx) => {
    const before = await change.read(tx)
    const result = await change.write(tx)
    const after = await change.read(tx)
    await tx.insert(auditLog).values({
      adminId: caller.userId,
      action: change.action,
      target: change.target,
      before,
      after,
    })
    return result
  })
}
