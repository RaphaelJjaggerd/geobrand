// The app a test starts runs no background jobs: the start-up `nightly` job reads `settings`
// and `entries` while a `beforeEach` truncates them, and Postgres ends one with a deadlock.
import { sql } from 'drizzle-orm'
import { expect, it } from 'vitest'

import { db } from '~/shared/db/client'

import { startApp } from './setup/auth-app'

async function nightlyJobs() {
  const [table] = await db().execute<{ name: string | null }>(
    sql`select to_regclass('pgboss.job')::text as name`,
  )
  if (!table?.name) return 0
  const [found] = await db().execute<{ count: number }>(
    sql`select count(*)::int as count from pgboss.job where name = 'nightly'`,
  )
  return found!.count
}

it('starts no nightly job', async () => {
  if (await nightlyJobs()) await db().execute(sql`delete from pgboss.job where name = 'nightly'`)
  const app = await startApp()
  try {
    await app.browser()('/api/health')
    // nothing to wait for when it works; started, the job is there within a second or so
    await new Promise((resolve) => setTimeout(resolve, 5000))
    expect(await nightlyJobs()).toBe(0)
  } finally {
    await app.close()
  }
})
