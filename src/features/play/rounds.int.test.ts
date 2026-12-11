import { inArray, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { databaseUrl } from '~/shared/db/url'

import { fillRounds } from './rounds'
import { categories, entries, rounds, settings } from './schema'

const db = createDb(databaseUrl())
// late in the UTC day, so a local-time slip would show
const now = new Date('2026-03-10T23:30:00Z')
const random = () => 0

const clean = () =>
  db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )

// enough of each tier for 16 days of 2, 2 and 1 without a repeat
async function content() {
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const tiers = [...Array<1>(40).fill(1), ...Array<2>(40).fill(2), ...Array<3>(20).fill(3)]
  await db.insert(entries).values(
    tiers.map((tier, i) => ({
      name: `Entry ${i}`,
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

const all = () => db.select().from(rounds).orderBy(rounds.date)
const on = async (date: string) => (await all()).find((round) => round.date === date)!
const hide = (id: number, status: 'hidden' | 'review' = 'hidden') =>
  db.execute(sql`update entries set status = ${status} where id = ${id}`)

beforeEach(async () => {
  await clean()
})
afterAll(async () => {
  await clean()
  await db.$client.end()
})

describe('rounds step', () => {
  it('fills yesterday to 14 days ahead with consecutive numbers', async () => {
    await content()
    await fillRounds(db, now, random)
    const made = await all()
    expect(made).toHaveLength(16)
    expect(made[0]).toMatchObject({ date: '2026-03-09', number: 9, source: 'auto', locked: false })
    expect(made[15]).toMatchObject({ date: '2026-03-24', number: 24 })
    expect(made.map((r) => r.number)).toEqual(Array.from({ length: 16 }, (_, i) => 9 + i))
    expect(made.every((r) => !r.flagged)).toBe(true)
    expect(new Set(made.flatMap((r) => r.entryIds)).size).toBe(80)
  })

  it('changes nothing on a second run', async () => {
    await content()
    await fillRounds(db, now, random)
    const first = await all()
    await fillRounds(db, now, () => 0.999)
    expect(await all()).toEqual(first)
  })

  it('replaces a hidden or review entry in an editable round, keeping the rest', async () => {
    await content()
    await fillRounds(db, now, random)
    const before = await on('2026-03-12') // today + 2, the first editable day
    const [a, gone, c, d, review] = before.entryIds as [number, number, number, number, number]
    await hide(gone)
    await hide(review, 'review')

    // another random, so a re-pick of all five would not give the same ones back
    await fillRounds(db, now, () => 0.999)

    const after = await on('2026-03-12')
    expect(after.entryIds).toHaveLength(5)
    expect(after.entryIds).not.toContain(gone)
    expect(after.entryIds).not.toContain(review)
    expect([after.entryIds[0], after.entryIds[2], after.entryIds[3]]).toEqual([a, c, d])
    expect(after.number).toBe(before.number)
  })

  it('re-picks when an edit changed an entry so the round breaks the tier mix or the athlete cap', async () => {
    await content()
    await fillRounds(db, now, random)
    const before = await on('2026-03-12')
    const tierOf = async (ids: number[]) =>
      (await db.select().from(entries).where(inArray(entries.id, ids))).map((e) => e.tier).sort()
    expect(await tierOf(before.entryIds)).toEqual([1, 1, 2, 2, 3])

    // the second entry moves from tier 1 to tier 3 and stays live
    await db.execute(sql`update entries set tier = 3 where id = ${before.entryIds[1]!}`)
    await fillRounds(db, now, () => 0.999)
    const after = await on('2026-03-12')
    expect(await tierOf(after.entryIds)).toEqual([1, 1, 2, 2, 3])
    expect(after.entryIds).not.toEqual(before.entryIds)

    // three athletes break the cap of two
    await db
      .update(entries)
      .set({ kind: 'athlete' })
      .where(inArray(entries.id, after.entryIds.slice(0, 3)))
    await fillRounds(db, now, () => 0.999)
    const last = await on('2026-03-12')
    const kinds = await db.select().from(entries).where(inArray(entries.id, last.entryIds))
    expect(kinds.filter((e) => e.kind === 'athlete').length).toBeLessThanOrEqual(2)
    expect(await tierOf(last.entryIds)).toEqual([1, 1, 2, 2, 3])
  })

  it('leaves a locked day, and every day up to tomorrow, unchanged', async () => {
    await content()
    await fillRounds(db, now, random)
    await db.execute(sql`update rounds set locked = true where date = '2026-03-15'`)
    const locked = await on('2026-03-15')
    const tomorrow = await on('2026-03-11')
    await hide(locked.entryIds[0]!)
    await hide(tomorrow.entryIds[0]!)

    await fillRounds(db, now, random)

    expect(await on('2026-03-15')).toEqual(locked)
    expect(await on('2026-03-11')).toEqual(tomorrow)
  })

  it('does not pick an entry that is not live', async () => {
    await content()
    await db.execute(sql`update entries set status = 'review' where id in (1, 41, 81)`)
    await fillRounds(db, now, random)
    const used = (await all()).flatMap((r) => r.entryIds)
    for (const id of [1, 41, 81]) expect(used).not.toContain(id)
  })

  it('does nothing before the database is seeded', async () => {
    await fillRounds(db, now, random)
    expect(await all()).toEqual([])
  })
})
