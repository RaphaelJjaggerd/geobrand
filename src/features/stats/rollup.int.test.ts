import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import type { PlayMode } from '~/core/play-mode'
import { createDb } from '~/shared/db/client'
import {
  categories,
  dailyStats,
  entries,
  entryStats,
  guesses,
  plays,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { rollUp } from './rollup.server'

const db = createDb(databaseUrl())

// the nightly run, just after the day it rolls up
const now = new Date('2026-03-10T03:00:00Z')
const at = (time: string) => new Date(`${time}Z`)

const clean = async () => {
  await db.execute(
    sql`truncate daily_stats, payments, entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

let turin: number
let nairobi: number
let unplayed: number
let playIds: number[]

beforeEach(async () => {
  await clean()
  const account = (id: string, created: string, isAnonymous = false) => ({
    id,
    name: id,
    email: `${id}@stats.invalid`,
    isAnonymous,
    createdAt: at(created),
  })
  await db.insert(user).values([
    account('ann', '2026-03-09T10:00:00'), // signed up on the day
    account('dee', '2026-03-08T23:59:59'), // the day before
    account('eve', '2026-03-10T00:00:00'), // the day after
    account('bob', '2026-03-01T00:00:00', true),
    account('cy', '2026-03-09T11:00:00', true), // a guest is no signup
  ])
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const entry = (name: string, lat: number, lon: number, country: string, region: string) => ({
    name,
    initials: name.slice(0, 2),
    city: name,
    lat,
    lon,
    country,
    region,
    kind: 'brand' as const,
    label: 'Cars',
    category: 'cars',
    tier: 1 as const,
    year: 1900,
  })
  const made = await db
    .insert(entries)
    .values([
      entry('Turin', 45.070312, 7.686856, 'Italy', 'Turin'),
      entry('Nairobi', -1.283333, 36.816667, 'Kenya', 'Nairobi'),
      entry('Osaka', 34.693725, 135.502254, 'Japan', 'Osaka'),
    ])
    .returning()
  ;[turin, nairobi, unplayed] = made.map((e) => e.id) as [number, number, number]

  const play = (
    userId: string,
    mode: PlayMode,
    started: string,
    total: number,
    finished = true,
  ) => ({
    userId,
    mode,
    startedAt: at(started),
    finishedAt: finished ? at(started) : null,
    total,
    clientDate: started.slice(0, 10),
  })
  const played = await db
    .insert(plays)
    .values([
      play('ann', 'daily', '2026-03-09T00:00:00', 4000),
      play('bob', 'daily', '2026-03-09T23:59:59', 1001),
      play('bob', 'practice', '2026-03-09T12:00:00', 500, false),
      // a places total is whatever the browser said, so it is in no average
      play('cy', 'places', '2026-03-09T13:00:00', 9999),
      play('bob', 'archive', '2026-03-08T23:59:59', 100),
      play('ann', 'archive', '2026-03-10T00:00:00', 200),
    ])
    .returning()
  playIds = played.map((p) => p.id)
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

type Stored = {
  matchedAnswer: 'base' | null
  kmOff: number | null
  pinCountry: string | null
  pinRegion: string | null
  points: number | null
}
const pinned = (kmOff: number, pinCountry: string, pinRegion: string, points: number) => ({
  matchedAnswer: 'base' as const,
  kmOff,
  pinCountry,
  pinRegion,
  points,
})
const noPin = { matchedAnswer: null, kmOff: null, pinCountry: null, pinRegion: null }

let shownSoFar = 0
async function guessed(entryId: number, stored: Stored) {
  const n = shownSoFar++
  await db.insert(guesses).values({
    ...stored,
    playId: playIds[Math.floor(n / 5) % playIds.length]!,
    idx: n % 5,
    entryId,
    shownAt: at('2026-03-09T12:00:00'),
    guessedAt: stored.points === null ? null : at('2026-03-09T12:00:10'),
  })
}

async function fixtureGuesses() {
  shownSoFar = 0
  await guessed(turin, pinned(3, 'Italy', 'Rome', 1000)) // within 25 km: the region
  await guessed(turin, pinned(40, 'Italy', 'Turin', 1000)) // the region
  await guessed(turin, pinned(500, 'Italy', 'Rome', 500)) // the country only, hinted
  await guessed(turin, pinned(6000, 'Kenya', 'Nairobi', 0)) // neither
  await guessed(turin, { ...noPin, points: 0 }) // timed out
  await guessed(turin, { ...noPin, points: null }) // shown, not yet guessed
  await guessed(nairobi, { ...noPin, points: 0 })
  await guessed(unplayed, { ...noPin, points: null })
}

describe('rollUp, entries', () => {
  it('counts the filled guesses of each entry, with the shares and the distance', async () => {
    await fixtureGuesses()

    await rollUp(db, now)

    expect(await db.select().from(entryStats).orderBy(entryStats.entryId)).toEqual([
      // 3 of 5 in the country, 2 of 5 in the region; km over the 4 pins
      { entryId: turin, plays: 5, countryPct: 60, regionPct: 40, avgKm: 1635.75, updatedAt: now },
      { entryId: nairobi, plays: 1, countryPct: 0, regionPct: 0, avgKm: null, updatedAt: now },
    ])
  })

  it('never puts more players in the region than in the country', async () => {
    shownSoFar = 0
    // scored as a miss, before the entry's region was corrected to where this pin is
    await guessed(turin, pinned(300, 'Italy', 'Turin', 0))

    await rollUp(db, now)

    expect(await db.select().from(entryStats)).toMatchObject([{ countryPct: 0, regionPct: 0 }])
  })
})

describe('rollUp, days', () => {
  it('sums up the UTC day that just ended', async () => {
    await rollUp(db, now)

    expect(await db.select().from(dailyStats)).toEqual([
      {
        date: '2026-03-09',
        players: 3, // ann, bob, cy
        newPlayers: 2, // ann and cy; bob had played the day before
        plays: 4,
        finished: 3,
        avgScore: 2501, // 4000 and 1001, rounded
        signups: 1, // ann
        plusBuys: 0,
        revenue: 0,
      },
    ])
  })

  it('writes a day on which nobody played', async () => {
    await rollUp(db, new Date('2026-03-20T03:00:00Z'))

    expect(await db.select().from(dailyStats)).toMatchObject([
      { date: '2026-03-19', players: 0, newPlayers: 0, plays: 0, finished: 0, avgScore: null },
    ])
  })
})

describe('rollUp, run again', () => {
  const stored = async () => ({
    entries: await db.select().from(entryStats).orderBy(entryStats.entryId),
    days: await db.select().from(dailyStats),
  })

  it('changes nothing', async () => {
    await fixtureGuesses()
    await rollUp(db, now)
    const first = await stored()
    expect(first.entries).toHaveLength(2)

    await rollUp(db, new Date('2026-03-10T04:00:00Z'))

    expect(await stored()).toEqual(first)
  })

  it('brings both tables up to date with what has happened since', async () => {
    await fixtureGuesses()
    await rollUp(db, now)
    await guessed(nairobi, pinned(1, 'Kenya', 'Nairobi', 1000))
    await db.update(plays).set({ finishedAt: at('2026-03-09T12:30:00') })
    const later = new Date('2026-03-10T04:00:00Z')

    await rollUp(db, later)

    const after = await stored()
    expect(after.entries[1]).toEqual({
      entryId: nairobi,
      plays: 2,
      countryPct: 50,
      regionPct: 50,
      avgKm: 1,
      updatedAt: later,
    })
    expect(after.days).toMatchObject([{ date: '2026-03-09', finished: 4 }])
  })
})
