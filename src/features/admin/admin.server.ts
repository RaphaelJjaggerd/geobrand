// The admin actions (PRD §3.9). Every one starts with `requireAdmin`; the
// refusal test walks `adminActions`, so a new action is covered by adding it here.
import { desc, eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { auditLog, user, type Json } from '~/shared/db/schema'

type Db = PostgresJsDatabase<Record<string, unknown>>
export type AdminCaller = { userId: string; role: string; now: Date }

/** Refuses anyone who is not an admin. Guests and players have the role `user`. */
export function requireAdmin(caller: AdminCaller) {
  if (caller.role !== 'admin') throw new Error('Not allowed')
}

type Change<T> = {
  action: string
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

export const adminActions = {
  /** Who the signed-in admin is. The admin pages call it before they show anything. */
  async me(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const [row] = await db
      .select({ id: user.id, email: user.email, nickname: user.nickname })
      .from(user)
      .where(eq(user.id, caller.userId))
    if (!row) throw new Error('Not allowed')
    return row
  },

  /** The latest changes, newest first. */
  async auditLog(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const rows = await db
      .select({
        id: auditLog.id,
        admin: user.email,
        action: auditLog.action,
        target: auditLog.target,
        before: auditLog.before,
        after: auditLog.after,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .leftJoin(user, eq(user.id, auditLog.adminId))
      .orderBy(desc(auditLog.id))
      .limit(200)
    // dates cross the boundary as ISO strings
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
  },
}
