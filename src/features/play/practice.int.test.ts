import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { entitlements, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

import { PRACTICE_LIMIT } from './inputs'
import { nextEntry, playResult, practiceLeft, startRound } from './plays.server'
import { categories, dailyUsage, entries, plays, rounds, settings } from './schema'

const db = createDb(databaseUrl())
const map = loadGeo()

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const practice = { mode: 'practice', today }
const as = (userId: string) => ({ userId, now, map, ipCountry: null })

const clean = async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

let ids: number[]

beforeEach(async () => {
  await clean()
  const users = ['ann', ...Array.from({ length: 12 }, (_, i) => `u${i}`)]
  await db.insert(user).values(users.map((id) => ({ id, name: id, email: `${id}@guest.invalid` })))
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01', preview: false } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  // 40 live entries in the 1, 1, 2, 2, 3 tier pattern, all brands
  const made = await db
    .insert(entries)
    .values(
      Array.from({ length: 40 }, (_, i) => ({
        name: `Entry ${i}`,
        initials: `E${i}`,
        kind: 'brand' as const,
        label: 'Cars',
        category: 'cars',
        tier: ([1, 1, 2, 2, 3] as const)[i % 5]!,
        year: 1900,
        city: 'Nairobi',
        lat: -1.283333,
        lon: 36.816667,
        country: 'Kenya',
        region: 'Nairobi',
      })),
    )
    .returning()
  ids = made.map((e) => e.id)
  // yesterday's, today's and tomorrow's rounds hold the first 15; a round in five days, the next 5
  const days = ['2026-03-09', today, '2026-03-11', '2026-03-15']
  await db.insert(rounds).values(
    days.map((date, i) => ({
      date,
      number: i + 9,
      entryIds: ids.slice(i * 5, i * 5 + 5),
      source: 'auto' as const,
    })),
  )
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

describe('brands practice', () => {
  it('refuses the fourth round of the day without Plus, and counts the day', async () => {
    for (let i = 0; i < 3; i++) await startRound(db, as('ann'), practice)

    await expect(startRound(db, as('ann'), practice)).rejects.toThrow(PRACTICE_LIMIT)

    expect(await db.select().from(plays)).toHaveLength(3)
    expect(await db.select().from(dailyUsage)).toEqual([
      { userId: 'ann', date: today, practiceRounds: 3, adHints: 0 },
    ])
    // another local day has its own count
    await expect(
      startRound(db, as('ann'), { mode: 'practice', today: '2026-03-11' }),
    ).resolves.toMatchObject({ idx: 0 })
  })

  it('says how many free rounds are left, brands and places together, and none with Plus', async () => {
    expect(await practiceLeft(db, as('ann'), { date: today })).toEqual({ plus: false, left: 3 })
    await startRound(db, as('ann'), practice)
    await startRound(db, as('ann'), { mode: 'places', today })
    expect(await practiceLeft(db, as('ann'), { date: today })).toEqual({ plus: false, left: 1 })

    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
    expect(await practiceLeft(db, as('ann'), { date: today })).toEqual({ plus: true, left: null })
  })

  it('starts the fourth round with an entitlement', async () => {
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
    for (let i = 0; i < 4; i++) await startRound(db, as('ann'), practice)

    expect(await db.select().from(plays)).toHaveLength(4)
  })

  it('takes no entry from yesterday’s, today’s or tomorrow’s round', async () => {
    const held = new Set(ids.slice(0, 15))
    const seen = new Set<number>()
    for (let i = 0; i < 12; i++) {
      const { playId } = await startRound(db, as(`u${i}`), practice)
      const [play] = await db.select().from(plays).where(eq(plays.id, playId))
      expect(play!.entryIds).toHaveLength(5)
      for (const id of play!.entryIds!) {
        expect(held.has(id)).toBe(false)
        seen.add(id)
      }
    }
    // the exclusion is not just luck: some entries outside the three days were taken
    expect(seen.size).toBeGreaterThan(5)
  })

  it('shows the play’s own entries one by one and gives a result with no round', async () => {
    const { playId } = await startRound(db, as('ann'), practice)
    const [play] = await db.select().from(plays).where(eq(plays.id, playId))

    const first = await nextEntry(db, as('ann'), { playId })

    expect(first!.entryId).toBe(play!.entryIds![0])
    await expect(playResult(db, as('ann'), { playId })).resolves.toMatchObject({
      roundNumber: null,
      betterThan: null,
      finished: false,
    })
  })

  it('gives a finished practice play no better-than figure', async () => {
    const { playId } = await startRound(db, as('ann'), practice)
    await db.update(plays).set({ finishedAt: new Date(), total: 2500 }).where(eq(plays.id, playId))

    await expect(playResult(db, as('ann'), { playId })).resolves.toMatchObject({
      roundNumber: null,
      betterThan: null,
      finished: true,
    })
  })

  it('refuses a day that is nowhere today, which would reset the count', async () => {
    await expect(
      startRound(db, as('ann'), { mode: 'practice', today: '2026-03-20' }),
    ).rejects.toThrow('date')
  })
})
