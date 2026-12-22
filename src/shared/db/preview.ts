// Who the preview shuts out (PRD §3.15), for every server function that lets someone play.
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { user } from './schema'
import { readSettings } from './settings'

type Db = PostgresJsDatabase<Record<string, unknown>>

/** Whether the preview is on and this user is a guest, or nobody. */
export async function shutByPreview(db: Db, userId: string | null) {
  if (!(await readSettings(db)).preview) return false
  if (userId === null) return true
  const [who] = await db.select({ guest: user.isAnonymous }).from(user).where(eq(user.id, userId))
  return !who || who.guest === true
}

/**
 * Whether the preview holds this user to the waitlist rules: one game, and Practice, Archive,
 * Places and Play friends locked. Everyone but an admin, while the preview is on.
 */
export async function waitlisted(db: Db, userId: string | null) {
  if (!(await readSettings(db)).preview) return false
  if (userId === null) return true
  const [who] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId))
  return who?.role !== 'admin'
}
