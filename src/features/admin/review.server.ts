// The Review queue (PRD §3.9): entries to look at, with their open reports, and the
// two one-step answers: fix the entry, or reject a report.
import { and, asc, eq, inArray, lt, or } from 'drizzle-orm'

import { addDays } from '~/core/dates'
import { entries, reports } from '~/shared/db/schema'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { reviewFix, reviewReject } from './inputs'

/** An entry not checked for longer than this many days is in the queue. */
export const STALE_DAYS = 365

const dayOf = (now: Date) => now.toISOString().slice(0, 10)

const openReports = (tx: Db, entryId: number) =>
  tx
    .select({ id: reports.id, status: reports.status })
    .from(reports)
    .where(and(eq(reports.entryId, entryId), eq(reports.status, 'open')))
    .orderBy(asc(reports.id))

export const reviewActions = {
  /**
   * Entries with status `review`, with an open report, or with `checkedAt` older than a year
   * (never checked is not stale: the seed leaves it empty). `factcheck` is empty until 3.8.
   */
  async reviewQueue(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const cutoff = addDays(dayOf(caller.now), -STALE_DAYS)
    const open = db.select({ id: reports.entryId }).from(reports).where(eq(reports.status, 'open'))
    const rows = await db
      .select()
      .from(entries)
      .where(
        or(eq(entries.status, 'review'), inArray(entries.id, open), lt(entries.checkedAt, cutoff)),
      )
      .orderBy(asc(entries.id))
    const ids = rows.map((r) => r.id)
    const found =
      ids.length === 0
        ? []
        : await db
            .select()
            .from(reports)
            .where(and(inArray(reports.entryId, ids), eq(reports.status, 'open')))
            .orderBy(asc(reports.id))
    return rows.map((e) => ({
      id: e.id,
      name: e.name,
      kind: e.kind,
      status: e.status,
      city: e.city,
      country: e.country,
      year: e.year,
      checkedAt: e.checkedAt,
      stale: e.checkedAt !== null && e.checkedAt < cutoff,
      reports: found
        .filter((r) => r.entryId === e.id)
        .map((r) => ({
          id: r.id,
          reason: r.reason,
          note: r.note,
          createdAt: r.createdAt.toISOString(),
        })),
      // the factcheck result, side by side with the reports, arrives with 3.8
      factcheck: null as string | null,
    }))
  },

  /**
   * The owner has corrected the entry (in its editor): every open report on it is
   * fixed, `checkedAt` is today, and the entry is live again.
   */
  async fixEntry(db: Db, caller: AdminCaller, input: { id: number; note?: string }) {
    requireAdmin(caller)
    const { id, note } = reviewFix.parse(input)
    const today = dayOf(caller.now)
    return audited(db, caller, {
      action: 'review.fix',
      target: `entry ${id}`,
      read: async (tx) => {
        const [row] = await tx
          .select({ status: entries.status, checkedAt: entries.checkedAt })
          .from(entries)
          .where(eq(entries.id, id))
        return row ? { ...row, openReports: (await openReports(tx, id)).map((r) => r.id) } : null
      },
      write: async (tx) => {
        const changed = await tx
          .update(entries)
          .set({ status: 'live', checkedAt: today })
          .where(eq(entries.id, id))
          .returning({ id: entries.id })
        if (changed.length === 0) throw new Error('No such entry')
        const fixed = await tx
          .update(reports)
          .set({ status: 'fixed', resolvedNote: note ?? null, resolvedAt: caller.now })
          .where(and(eq(reports.entryId, id), eq(reports.status, 'open')))
          .returning({ id: reports.id })
        return { fixed: fixed.length }
      },
    })
  },

  /** The report is wrong: it is closed as rejected and the entry is left as it is. */
  async rejectReport(db: Db, caller: AdminCaller, input: { reportId: number; note?: string }) {
    requireAdmin(caller)
    const { reportId, note } = reviewReject.parse(input)
    return audited(db, caller, {
      action: 'review.reject',
      target: `report ${reportId}`,
      read: async (tx) => {
        const [row] = await tx
          .select({ status: reports.status, entryId: reports.entryId })
          .from(reports)
          .where(eq(reports.id, reportId))
        return row ?? null
      },
      write: async (tx) => {
        const changed = await tx
          .update(reports)
          .set({ status: 'rejected', resolvedNote: note ?? null, resolvedAt: caller.now })
          .where(and(eq(reports.id, reportId), eq(reports.status, 'open')))
          .returning({ id: reports.id })
        if (changed.length === 0) throw new Error('No open report with that id')
      },
    })
  },
}
