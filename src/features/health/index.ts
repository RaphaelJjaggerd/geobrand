import { sql } from 'drizzle-orm'

import { db } from '~/shared/db/client'

export type Health = { status: 'ok' | 'error'; database: 'up' | 'down' }

export async function checkHealth(database = db()): Promise<Health> {
  try {
    await database.execute(sql`select 1`)
    return { status: 'ok', database: 'up' }
  } catch (error) {
    console.error('health: database check failed', error)
    return { status: 'error', database: 'down' }
  }
}
