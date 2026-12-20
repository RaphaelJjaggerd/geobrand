// The Overview's counts, 30 day charts and server health (PRD §3.9). "Today" is the UTC day, as in
// `dailyStats` (§3.4). The last backup is the newest object under the backup prefix in the bucket (10.2).
import { and, count, countDistinct, eq, gte, lt, sql } from 'drizzle-orm'

import { addDays } from '~/core/dates'
import { dailyStats, plays, reports, user } from '~/shared/db/schema'
import { storage, type Storage } from '~/shared/platform/storage'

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

/** The 30 days before `today`, oldest first. A day the nightly job wrote no row for is nulls. */
async function lastDays(db: Db, today: string) {
  const first = addDays(today, -30)
  const rows = await db
    .select()
    .from(dailyStats)
    .where(and(gte(dailyStats.date, first), lt(dailyStats.date, today)))
  const byDate = new Map(rows.map((row) => [row.date, row]))
  return Array.from({ length: 30 }, (_, i) => {
    const date = addDays(first, i)
    const row = byDate.get(date)
    return {
      date,
      players: row?.players ?? null,
      plays: row?.plays ?? null,
      finishRate: row?.plays ? Math.round((row.finished / row.plays) * 100) : null,
      averageScore: row?.avgScore ?? null,
      signups: row?.signups ?? null,
      plusBuys: row?.plusBuys ?? null,
      revenueCents: row?.revenue ?? null,
    }
  })
}

/**
 * When the newest backup in the bucket was made. The host's scheduled backup (Dokploy's) writes
 * under `BACKUP_PREFIX` (default `backups/`); this only reads. A bucket that cannot be read is
 * `unreadable`, so the page still loads and says so.
 */
async function lastBackup(store: Storage) {
  try {
    const found = await store.newest(process.env.BACKUP_PREFIX || 'backups/')
    return { at: found?.modifiedAt.toISOString() ?? null, unreadable: false }
  } catch {
    return { at: null, unreadable: true }
  }
}

export const overviewActions = {
  async overview(db: Db, caller: AdminCaller, store: Storage = storage()) {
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
      days: await lastDays(db, date),
      databaseBytes: Number(size!.bytes),
      jobs: await jobQueue(db),
      lastBackup: await lastBackup(store),
    }
  },
}
