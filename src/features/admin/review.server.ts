// The Review queue (PRD §3.9): entries to look at, with their open reports, and the
// two one-step answers: fix the entry, or reject a report.
import { and, asc, eq, inArray, lt, or, sql } from 'drizzle-orm'

import { addDays } from '~/core/dates'
import { describeFactcheck } from '~/features/factcheck'
import { entries, factchecks, reports } from '~/shared/db/schema'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { enqueueFactcheck } from '~/features/factcheck'
import { databaseUrl } from '~/shared/db/url'
import { factcheckRequest, reviewFix, reviewReject } from './inputs'

/** An entry not checked for longer than this many days is in the queue. */
export const STALE_DAYS = 365

const dayOf = (now: Date) => now.toISOString().slice(0, 10)

const describeOrNull = (row: typeof factchecks.$inferSelect | undefined) =>
  row ? describeFactcheck(row) : null

const openReports = (tx: Db, entryId: number) =>
  tx
    .select({ id: reports.id, status: reports.status })
    .from(reports)
    .where(and(eq(reports.entryId, entryId), eq(reports.status, 'open')))
    .orderBy(asc(reports.id))

export const reviewActions = {
  /**
   * Entries with status `review`, with an open report, or with `checkedAt` older than a year
   * (never checked is not stale: the seed leaves it empty), or whose factcheck found a mismatch
   * or could not run.
   */
  async reviewQueue(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const cutoff = addDays(dayOf(caller.now), -STALE_DAYS)
    const open = db.select({ id: reports.entryId }).from(reports).where(eq(reports.status, 'open'))
    const flagged = db
      .select({ id: factchecks.entryId })
      .from(factchecks)
      .where(inArray(factchecks.status, ['mismatch', 'error']))
    const rows = await db
      .select()
      .from(entries)
      .where(
        or(
          eq(entries.status, 'review'),
          inArray(entries.id, open),
          inArray(entries.id, flagged),
          lt(entries.checkedAt, cutoff),
        ),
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
    const checks = ids.length
      ? await db.select().from(factchecks).where(inArray(factchecks.entryId, ids))
      : []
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
      factcheck: describeOrNull(checks.find((c) => c.entryId === e.id)),
    }))
  },

  /**
   * The owner has corrected the entry (in its editor): every open report on it is
   * fixed, `checkedAt` is today, and the entry is live again. A hidden entry stays
   * hidden: only the owner's "Make live" brings it back.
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
        if (!row) return null
        const [check] = await tx
          .select({ status: factchecks.status })
          .from(factchecks)
          .where(eq(factchecks.entryId, id))
        return {
          ...row,
          openReports: (await openReports(tx, id)).map((r) => r.id),
          factcheck: check?.status ?? null,
        }
      },
      write: async (tx) => {
        const changed = await tx
          .update(entries)
          .set({
            status: sql`case when ${entries.status} = 'hidden' then ${entries.status} else 'live' end`,
            checkedAt: today,
          })
          .where(eq(entries.id, id))
          .returning({ id: entries.id })
        if (changed.length === 0) throw new Error('No such entry')
        // the owner has looked at the factcheck's mismatch or error: it leaves the queue
        await tx
          .update(factchecks)
          .set({ status: 'fixed' })
          .where(and(eq(factchecks.entryId, id), inArray(factchecks.status, ['mismatch', 'error'])))
        const fixed = await tx
          .update(reports)
          .set({ status: 'fixed', resolvedNote: note ?? null, resolvedAt: caller.now })
          .where(and(eq(reports.entryId, id), eq(reports.status, 'open')))
          .returning({ id: reports.id })
        return { fixed: fixed.length }
      },
    })
  },

  /** Queues a factcheck run (the `factcheck` job); the differences arrive in this queue. */
  async requestFactcheck(_db: Db, caller: AdminCaller, input: { ids?: number[] } = {}) {
    requireAdmin(caller)
    const { ids } = factcheckRequest.parse(input)
    return { queued: (await enqueueFactcheck(databaseUrl(), ids ? { ids } : {})) !== null }
  },

  /** Queues a run that fills the missing short facts from Wikipedia; a fact already there is kept. */
  async requestFacts(_db: Db, caller: AdminCaller, input: { ids?: number[] } = {}) {
    requireAdmin(caller)
    const { ids } = factcheckRequest.parse(input)
    return {
      queued:
        (await enqueueFactcheck(databaseUrl(), {
          ...(ids ? { ids } : {}),
          facts: true,
          adminId: caller.userId,
        })) !== null,
    }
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
