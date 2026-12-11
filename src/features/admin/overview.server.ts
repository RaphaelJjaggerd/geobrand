// The Overview's counts and server health (PRD §3.9). "Today" is the UTC day, as in
// `dailyStats` (§3.4). The 30 day charts come with 4.8b, the last backup with 8.4b.
import { and, count, countDistinct, eq, gte, lt, sql } from 'drizzle-orm'

import { addDays } from '~/core/dates'
import { plays, reports, user } from '~/shared/db/schema'

import { requireAdmin, type AdminCaller, type Db } from './guard.server'

/** The jobs of each queue that have not finished well. No rows before pg-boss first starts. */
async function jobQueue(db: Db) {
  const [found] = await db.execute<{ ready: boolean }>(
    sql`select to_regclass('pgboss.job') is not null as ready`,
  )
  if (!found?.ready) return []
  const rows = await db.execute<{
    queue: string
    waiting: number
    active: number
    failed: number
  }>(sql`
    select name as queue,
      count(*) filter (where state in ('created', 'retry'))::int as waiting,
      count(*) filter (where state = 'active')::int as active,
      count(*) filter (where state = 'failed')::int as failed
    from pgboss.job
    where state in ('created', 'retry', 'active', 'failed') and name not like '\\_\\_%'
    group by name
    order by name
  `)
  return [...rows]
}

export const overviewActions = {
  async overview(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const date = caller.now.toISOString().slice(0, 10)
    const from = new Date(`${date}T00:00:00Z`)
    const to = new Date(`${addDays(date, 1)}T00:00:00Z`)

    const [played] = await db
      .select({
        plays: count(),
        players: countDistinct(plays.userId),
        finished: count(plays.finishedAt),
        averageScore: sql<
          number | null
        >`round(avg(${plays.total}) filter (where ${plays.finishedAt} is not null))::int`,
      })
      .from(plays)
      .where(and(gte(plays.startedAt, from), lt(plays.startedAt, to)))
    const [signed] = await db
      .select({ n: count() })
      .from(user)
      .where(
        and(
          sql`${user.isAnonymous} is not true`,
          gte(user.createdAt, from),
          lt(user.createdAt, to),
        ),
      )
    const [open] = await db.select({ n: count() }).from(reports).where(eq(reports.status, 'open'))
    const [size] = await db.execute<{ bytes: string }>(
      sql`select pg_database_size(current_database()) as bytes`,
    )

    return {
      date,
      ...played!,
      signups: signed!.n,
      // payments arrive with 6.2
      plusBuys: 0,
      revenueCents: 0,
      openReports: open!.n,
      databaseBytes: Number(size!.bytes),
      jobs: await jobQueue(db),
    }
  },
}
