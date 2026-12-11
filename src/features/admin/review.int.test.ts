import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { auditLog, categories, entries, factchecks, reports, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

const entry = (name: string, extra: Partial<typeof entries.$inferInsert> = {}) => ({
  name,
  initials: name.slice(0, 2),
  kind: 'brand' as const,
  label: 'Phones',
  category: 'food',
  tier: 1 as const,
  year: 1997,
  city: 'Nairobi',
  lat: -1.29,
  lon: 36.82,
  country: 'Kenya',
  region: 'Nairobi',
  checkedAt: '2026-01-01',
  ...extra,
})

const report = (entryId: number, userId: string, status: 'open' | 'fixed' = 'open') => ({
  entryId,
  userId,
  status,
  reason: 'country' as const,
  clientDate: '2026-03-10',
})

// entries: 1 in review with two open reports, 2 live with one open report,
// 3 live and checked 2025-03-09 (a year and a day ago), 4 live and fine,
// 5 live and checked exactly a year ago, 6 live with only a fixed report
beforeEach(async () => {
  await db.execute(sql`truncate audit_log, reports, entries, categories restart identity cascade`)
  await db.delete(user)
  await db.insert(user).values(
    ['owner', 'ann', 'bob'].map((id) => ({
      id,
      name: id,
      email: `${id}@example.com`,
      role: id === 'owner' ? 'admin' : 'user',
    })),
  )
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
  await db
    .insert(entries)
    .values([
      entry('One', { status: 'review' }),
      entry('Two'),
      entry('Three', { checkedAt: '2025-03-09' }),
      entry('Four'),
      entry('Five', { checkedAt: '2025-03-10' }),
      entry('Six'),
    ])
  await db
    .insert(reports)
    .values([report(1, 'ann'), report(1, 'bob'), report(2, 'ann'), report(6, 'ann', 'fixed')])
})

describe('the review queue', () => {
  it('lists review entries, entries with an open report and entries not checked for a year', async () => {
    const queue = await adminActions.reviewQueue(db, owner)
    expect(queue.map((e) => e.id)).toEqual([1, 2, 3])
    expect(queue[0]!.reports).toHaveLength(2)
    expect(queue[1]!.reports).toHaveLength(1)
    expect(queue[2]).toMatchObject({ stale: true, reports: [] })
  })

  it('lists an entry whose factcheck errored, until the owner presses Fixed', async () => {
    await db.insert(factchecks).values({
      entryId: 4,
      status: 'error',
      item: null,
      findings: [{ check: 'error', ours: '', wikidata: 'timed out' }],
      checkedAt: owner.now,
    })
    const queue = await adminActions.reviewQueue(db, owner)
    expect(queue.find((e) => e.id === 4)?.factcheck).toBe('not checked, error: Wikidata timed out')

    await adminActions.fixEntry(db, owner, { id: 4 })
    expect((await adminActions.reviewQueue(db, owner)).map((e) => e.id)).not.toContain(4)
  })
})

describe('fixing an entry', () => {
  it('resolves every open report on it, returns it to live and stamps checkedAt', async () => {
    const result = await adminActions.fixEntry(db, owner, { id: 1, note: 'Moved to Nairobi' })
    expect(result).toEqual({ fixed: 2 })

    const [fixed] = await db.select().from(entries).where(eq(entries.id, 1))
    expect(fixed).toMatchObject({ status: 'live', checkedAt: '2026-03-10' })
    const own = await db.select().from(reports).where(eq(reports.entryId, 1))
    expect(own.map((r) => r.status)).toEqual(['fixed', 'fixed'])
    expect(own[0]).toMatchObject({ resolvedNote: 'Moved to Nairobi' })
    expect(own[0]!.resolvedAt).not.toBeNull()

    // another entry's report is not touched
    const [other] = await db.select().from(reports).where(eq(reports.entryId, 2))
    expect(other!.status).toBe('open')
    expect((await adminActions.reviewQueue(db, owner)).map((e) => e.id)).toEqual([2, 3])
  })

  it('leaves a hidden entry hidden', async () => {
    await db.update(entries).set({ status: 'hidden' }).where(eq(entries.id, 2))
    expect(await adminActions.fixEntry(db, owner, { id: 2 })).toEqual({ fixed: 1 })
    const [e] = await db.select().from(entries).where(eq(entries.id, 2))
    expect(e).toMatchObject({ status: 'hidden', checkedAt: '2026-03-10' })
  })

  it('writes one audit row with the reports before and the state after', async () => {
    await adminActions.fixEntry(db, owner, { id: 1 })
    const [row] = await db.select().from(auditLog)
    expect(row).toMatchObject({ action: 'review.fix', target: 'entry 1' })
    expect(row!.before).toMatchObject({ status: 'review', openReports: [1, 2] })
    expect(row!.after).toMatchObject({ status: 'live', openReports: [] })
  })

  it('refuses an entry that does not exist, and writes no audit row', async () => {
    await expect(adminActions.fixEntry(db, owner, { id: 99 })).rejects.toThrow('No such entry')
    expect(await db.select().from(auditLog)).toHaveLength(0)
  })
})

describe('rejecting a report', () => {
  it('closes that report as rejected and leaves the entry and its other reports', async () => {
    await adminActions.rejectReport(db, owner, { reportId: 1, note: 'Correct as it is' })
    const own = await db.select().from(reports).where(eq(reports.entryId, 1)).orderBy(reports.id)
    expect(own.map((r) => r.status)).toEqual(['rejected', 'open'])
    expect(own[0]).toMatchObject({ resolvedNote: 'Correct as it is' })
    const [e] = await db.select().from(entries).where(eq(entries.id, 1))
    expect(e!.status).toBe('review')
    const [row] = await db.select().from(auditLog)
    expect(row).toMatchObject({ action: 'review.reject', target: 'report 1' })
  })

  it('refuses a report that is not open', async () => {
    await adminActions.rejectReport(db, owner, { reportId: 1 })
    await expect(adminActions.rejectReport(db, owner, { reportId: 1 })).rejects.toThrow(
      'No open report',
    )
  })
})
