// A player's report on an answer (PRD §3.4). Callers pass who is asking and the time.
import { and, count, eq, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { isLocalDate } from '~/core/dates'
import { entries, reports, settings } from '~/shared/db/schema'

import { ALREADY_REPORTED, REPORT_LIMIT, reportInput } from './inputs'

type Db = PostgresJsDatabase<Record<string, unknown>>
type Caller = { userId: string; now: Date }

// until the Settings screen (3.9) writes `reportsPerDay`
const REPORTS_PER_DAY = 10
// open reports that take an entry out of future rounds (§3.4)
const REPORTS_TO_REVIEW = 3

/**
 * One report per user per entry, a daily count limit, and the third open report
 * moves a live entry to review.
 */
export async function reportAnswer(db: Db, { userId, now }: Caller, input: unknown) {
  const { entryId, reason, note, date } = reportInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')
  const [config] = await db.select().from(settings)
  const limit = config?.json.reportsPerDay ?? REPORTS_PER_DAY

  await db.transaction(async (tx) => {
    // one player's reports queue up, so two sent at once cannot both pass the daily count
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'report:' + userId}))`)
    // the entry is locked, so two last reports cannot both count two
    const [entry] = await tx.select().from(entries).where(eq(entries.id, entryId)).for('update')
    if (!entry) throw new Error('No such entry')
    // a repeat is told so even at the limit: the screen shows the button used up
    const [already] = await tx
      .select({ id: reports.id })
      .from(reports)
      .where(and(eq(reports.userId, userId), eq(reports.entryId, entryId)))
    if (already) throw new Error(ALREADY_REPORTED)
    const [today] = await tx
      .select({ n: count() })
      .from(reports)
      .where(and(eq(reports.userId, userId), eq(reports.clientDate, date)))
    if (today!.n >= limit) throw new Error(REPORT_LIMIT)
    await tx
      .insert(reports)
      .values({ entryId, userId, reason, note: note.trim() || null, clientDate: date })

    const [open] = await tx
      .select({ n: count() })
      .from(reports)
      .where(and(eq(reports.entryId, entryId), eq(reports.status, 'open')))
    if (open!.n >= REPORTS_TO_REVIEW && entry.status === 'live')
      await tx.update(entries).set({ status: 'review' }).where(eq(entries.id, entryId))
  })
  return { reported: true as const }
}
