import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import {
  auditLog,
  categories,
  entries,
  homeStickerSets,
  rounds,
  settings,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

// today is 2026-03-10 (UTC); the first changeable day is the 12th
const now = new Date('2026-03-10T23:30:00Z')
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }

// ids 1-10 tier 1, 11-20 tier 2, 21-30 tier 3; the last tier 1 and tier 2 are athletes
async function content() {
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const tiers = [...Array<1>(10).fill(1), ...Array<2>(10).fill(2), ...Array<3>(10).fill(3)]
  await db.insert(entries).values(
    tiers.map((tier, i) => ({
      name: `Entry ${i + 1}`,
      initials: 'E',
      kind: 'brand' as const,
      label: 'Cars',
      category: 'cars',
      tier,
      year: 1900,
      city: 'Turin',
      lat: 45,
      lon: 7.7,
      country: 'Italy',
      region: 'Turin',
    })),
  )
}

const round = (date: string, entryIds: number[], extra: { locked?: boolean } = {}) =>
  db.insert(rounds).values({ date, number: 1, entryIds, source: 'auto', ...extra })
const on = async (date: string) => (await db.select().from(rounds).where(eq(rounds.date, date)))[0]
const day = async (date: string) =>
  (await adminActions.rounds(db, owner)).find((d) => d.date === date)!

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, home_sticker_sets, rounds, entries, categories, settings restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'o@example.com', role: 'admin' })
  await content()
})

describe('rounds calendar', () => {
  it('lists 60 days from today with the near ones read-only', async () => {
    const days = await adminActions.rounds(db, owner)
    expect(days).toHaveLength(60)
    expect(days.slice(0, 3).map((d) => [d.date, d.readOnly])).toEqual([
      ['2026-03-10', true],
      ['2026-03-11', true],
      ['2026-03-12', false],
    ])
    expect(days[59]!.date).toBe('2026-05-08')
  })

  it('swap keeps five entries, marks the round manual and warns on a broken mix', async () => {
    await round('2026-03-12', [1, 2, 11, 12, 21])
    expect((await day('2026-03-12')).warnings).toEqual([])
    await adminActions.swapEntry(db, owner, { date: '2026-03-12', idx: 4, entryId: 3 })
    const after = await on('2026-03-12')
    expect(after).toMatchObject({ entryIds: [1, 2, 11, 12, 3], source: 'manual' })
    expect(after!.entryIds).toHaveLength(5)
    expect((await day('2026-03-12')).warnings).toContain('Tier mix is not 1, 1, 2, 2, 3')
    expect(await db.select().from(auditLog)).toHaveLength(1)
  })

  it('swap refuses an entry already in the round, a hidden one and one on the home globe', async () => {
    await round('2026-03-12', [1, 2, 11, 12, 21])
    await db.execute(sql`update entries set status = 'hidden' where id = 4`)
    await db.insert(homeStickerSets).values({ date: '2026-03-09', entryIds: [5] })
    const swap = (entryId: number) =>
      adminActions.swapEntry(db, owner, { date: '2026-03-12', idx: 0, entryId })
    await expect(swap(2)).rejects.toThrow('already in the round')
    await expect(swap(4)).rejects.toThrow('not live')
    await expect(swap(5)).rejects.toThrow('home globe')
    expect((await on('2026-03-12'))!.entryIds).toEqual([1, 2, 11, 12, 21])
  })

  it('refuses a change to a round dated today + 1 or earlier', async () => {
    await round('2026-03-11', [1, 2, 11, 12, 21])
    const before = await on('2026-03-11')
    await expect(
      adminActions.swapEntry(db, owner, { date: '2026-03-11', idx: 0, entryId: 3 }),
    ).rejects.toThrow('cannot be changed')
    await expect(
      adminActions.lockRound(db, owner, { date: '2026-03-10', locked: true }),
    ).rejects.toThrow('cannot be changed')
    await expect(adminActions.regenerateRound(db, owner, { date: '2026-03-11' })).rejects.toThrow(
      'cannot be changed',
    )
    expect(await on('2026-03-11')).toEqual(before)
    expect(await db.select().from(auditLog)).toHaveLength(0)
  })

  it('a lock on day 30 creates the round, and refuses a day past 60', async () => {
    await adminActions.lockRound(db, owner, { date: '2026-04-09', locked: true })
    const made = await on('2026-04-09')
    expect(made).toMatchObject({ locked: true, number: 40, source: 'manual' })
    expect(made!.entryIds).toHaveLength(5)
    await expect(
      adminActions.lockRound(db, owner, { date: '2026-05-09', locked: true }),
    ).rejects.toThrow('next 60 days')
  })

  it('regenerate picks a day again and skips a locked day', async () => {
    await round('2026-03-12', [1, 2, 11, 12, 21])
    await adminActions.regenerateRound(db, owner, { date: '2026-03-12' })
    const picked = await on('2026-03-12')
    expect(picked!.entryIds).toHaveLength(5)
    expect(picked!.source).toBe('manual')

    await adminActions.lockRound(db, owner, { date: '2026-03-12', locked: true })
    const locked = await on('2026-03-12')
    const logged = (await db.select().from(auditLog)).length
    expect(await adminActions.regenerateRound(db, owner, { date: '2026-03-12' })).toEqual({
      regenerated: false,
    })
    expect(await on('2026-03-12')).toEqual(locked)
    expect(await db.select().from(auditLog)).toHaveLength(logged)
  })

  it('a hand-made round never takes an entry from a sticker set dated yesterday or later', async () => {
    // only entries 1, 11 and 21 may be used: the rest are on the globe
    const free = new Set([1, 2, 11, 12, 21])
    await db.insert(homeStickerSets).values({
      date: '2026-03-09',
      entryIds: Array.from({ length: 30 }, (_, i) => i + 1).filter((id) => !free.has(id)),
    })
    for (let i = 0; i < 5; i++) {
      await adminActions.regenerateRound(db, owner, { date: '2026-03-13' })
      expect(new Set((await on('2026-03-13'))!.entryIds)).toEqual(free)
    }
  })

  it('warns of a repeat within 180 days, and of a review entry on a locked day', async () => {
    await round('2026-03-12', [1, 2, 11, 12, 21])
    await round('2026-03-20', [1, 3, 13, 14, 22], { locked: true })
    await db.execute(sql`update entries set status = 'review' where id = 3`)
    expect((await day('2026-03-12')).warnings.join()).toContain('Repeats within 180 days: Entry 1')
    expect((await day('2026-03-20')).warnings.join()).toContain('Locked day holds a review entry')
    expect((await day('2026-03-12')).warnings.join()).not.toContain('Locked day')
    // the same review entry on an unlocked day gives no such warning
    await round('2026-03-25', [3, 5, 13, 14, 22])
    expect((await day('2026-03-25')).warnings.join()).not.toContain('Locked day')
  })

  it('a swap on a day with no round makes the round, with the entry in that place', async () => {
    expect(await on('2026-03-30')).toBeUndefined()
    await adminActions.swapEntry(db, owner, { date: '2026-03-30', idx: 2, entryId: 15 })
    const made = await on('2026-03-30')
    expect(made).toMatchObject({ number: 30, source: 'manual' })
    expect(made!.entryIds).toHaveLength(5)
    expect(made!.entryIds[2]).toBe(15)
    expect(new Set(made!.entryIds).size).toBe(5)
    // the other four are picked around the entry, so the mix holds
    expect((await day('2026-03-30')).warnings).toEqual([])
    expect((await db.select().from(auditLog)).map((a) => a.action)).toEqual(['round.swap'])
  })

  it('a sticker set dated two days ago no longer blocks an entry', async () => {
    await round('2026-03-12', [1, 2, 11, 12, 21])
    await db.insert(homeStickerSets).values({ date: '2026-03-08', entryIds: [5] })
    await adminActions.swapEntry(db, owner, { date: '2026-03-12', idx: 0, entryId: 5 })
    expect((await on('2026-03-12'))!.entryIds[0]).toBe(5)
  })

  it('a swap sets the flag when the entry repeats within 180 days, and clears it when not', async () => {
    await round('2026-03-12', [1, 2, 11, 12, 21])
    await round('2026-03-20', [3, 4, 13, 14, 22])
    await adminActions.swapEntry(db, owner, { date: '2026-03-20', idx: 0, entryId: 1 })
    expect((await on('2026-03-20'))!.flagged).toBe(true)
    await adminActions.swapEntry(db, owner, { date: '2026-03-20', idx: 0, entryId: 5 })
    expect((await on('2026-03-20'))!.flagged).toBe(false)
  })
})
