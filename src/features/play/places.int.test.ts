import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { entitlements, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

import { PRACTICE_LIMIT } from './inputs'
import { finishPlaces, placesPlus, placesSet } from './places.server'
import { nextEntry, startRound } from './plays.server'
import { categories, dailyUsage, entries, plays, rounds, settings } from './schema'

const db = createDb(databaseUrl())
const map = loadGeo()

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const practice = { mode: 'practice', today }
const places = { mode: 'places', today }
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

describe('places practice', () => {
  it('counts places and brands rounds together towards the 3 a day', async () => {
    await startRound(db, as('ann'), places)
    await startRound(db, as('ann'), practice)
    await startRound(db, as('ann'), places)

    await expect(startRound(db, as('ann'), places)).rejects.toThrow(PRACTICE_LIMIT)
    await expect(startRound(db, as('ann'), practice)).rejects.toThrow(PRACTICE_LIMIT)
    expect((await db.select().from(dailyUsage))[0]!.practiceRounds).toBe(3)
    const modes = (await db.select().from(plays)).map((p) => p.mode).sort()
    expect(modes).toEqual(['places', 'places', 'practice'])
  })

  it('says whether the player has Plus', async () => {
    expect(await placesPlus(db, as('ann'))).toBe(false)
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
    expect(await placesPlus(db, as('ann'))).toBe(true)
  })

  it('starts the fourth places round with an entitlement', async () => {
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
    for (let i = 0; i < 4; i++) await startRound(db, as('ann'), places)

    expect(await db.select().from(plays)).toHaveLength(4)
  })

  it('shows no entry through nextEntry', async () => {
    const { playId } = await startRound(db, as('ann'), places)

    await expect(nextEntry(db, as('ann'), { playId })).rejects.toThrow('no entries')
  })

  it('offers countries, regions and cities, and no entry name', async () => {
    const set = await placesSet(db, { map })

    expect(new Set(set.map((p) => p.kind))).toEqual(new Set(['country', 'region', 'city']))
    expect(set.filter((p) => p.kind === 'city').map((p) => p.name)).toEqual(['Nairobi'])
    expect(set.some((p) => /^Entry \d+$/.test(p.name))).toBe(false)
    expect(JSON.stringify(set)).not.toMatch(/Entry \d/)
  })
})

describe('finishPlaces', () => {
  it('saves the total once and ends the play', async () => {
    const { playId } = await startRound(db, as('ann'), places)

    await finishPlaces(db, as('ann'), { playId, total: 3400 })

    const [play] = await db.select().from(plays).where(eq(plays.id, playId))
    expect(play).toMatchObject({ total: 3400, finishedAt: now })
    await expect(finishPlaces(db, as('ann'), { playId, total: 5000 })).rejects.toThrow(
      'No unfinished',
    )
  })

  it('refuses another player’s round, a brands practice round and a total out of range', async () => {
    const mine = await startRound(db, as('ann'), places)
    const brands = await startRound(db, as('ann'), practice)

    await expect(finishPlaces(db, as('u0'), { playId: mine.playId, total: 10 })).rejects.toThrow(
      'No unfinished',
    )
    await expect(finishPlaces(db, as('ann'), { playId: brands.playId, total: 10 })).rejects.toThrow(
      'No unfinished',
    )
    await expect(
      finishPlaces(db, as('ann'), { playId: mine.playId, total: 5001 }),
    ).rejects.toThrow()
  })
})
