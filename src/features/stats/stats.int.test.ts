import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { addDays } from '~/core/dates'
import { createDb } from '~/shared/db/client'
import { categories, entries, guesses, plays, rounds, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { myStats } from './stats.server'

const db = createDb(databaseUrl())

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const daysAgo = (days: number) => addDays(today, -days)

const clean = async () => {
  await db.execute(
    sql`truncate guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

let entryId: number

beforeEach(async () => {
  await clean()
  await db.insert(user).values([
    { id: 'ann', name: 'ann', email: 'ann@example.com', isAnonymous: false },
    { id: 'gus', name: 'gus', email: 'gus@guest.invalid', isAnonymous: true },
  ])
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const [entry] = await db
    .insert(entries)
    .values({
      name: 'Fiat',
      initials: 'F',
      kind: 'brand',
      label: 'Cars',
      category: 'cars',
      tier: 1,
      year: 1899,
      city: 'Turin',
      lat: 45.070312,
      lon: 7.686856,
      country: 'Italy',
      region: 'Turin',
      originCity: 'Osaka',
      originLat: 34.693725,
      originLon: 135.502254,
      originCountry: 'Japan',
      originRegion: 'Osaka',
    })
    .returning()
  entryId = entry!.id
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

let number = 0

/** A play of the round dated `date`, made on that day unless `on` says otherwise. */
async function played(
  userId: string,
  date: string,
  { total = 3000, mode = 'daily' as 'daily' | 'archive', finished = true, on = date } = {},
) {
  const [existing] = await db
    .select()
    .from(rounds)
    .where(sql`${rounds.date} = ${date}`)
  const round =
    existing ??
    (
      await db
        .insert(rounds)
        .values({ date, number: ++number, entryIds: [entryId], source: 'auto' })
        .returning()
    )[0]!
  const at = new Date(`${on}T10:00:00Z`)
  const [play] = await db
    .insert(plays)
    .values({
      userId,
      roundId: round.id,
      mode,
      startedAt: at,
      finishedAt: finished ? at : null,
      total,
      clientDate: on,
    })
    .returning()
  return play!.id
}

const stats = (userId = 'ann', date = today) => myStats(db, { userId, now }, { date })

describe('streak', () => {
  it('counts consecutive local days up to today', async () => {
    for (const days of [2, 1, 0]) await played('ann', daysAgo(days))

    expect((await stats()).streak).toBe(3)
  })

  it('still stands when today is not yet played', async () => {
    for (const days of [2, 1]) await played('ann', daysAgo(days))

    expect((await stats()).streak).toBe(2)
  })

  it('still stands for somebody whose date has gone back a day since they played', async () => {
    for (const days of [0, -1]) await played('ann', daysAgo(days))

    expect((await stats()).streak).toBe(2)
  })

  it('breaks on a gap', async () => {
    for (const days of [4, 3, 1, 0]) await played('ann', daysAgo(days))

    expect((await stats()).streak).toBe(2)
  })

  it('is 0 once a whole day has been missed', async () => {
    for (const days of [3, 2]) await played('ann', daysAgo(days))

    expect((await stats()).streak).toBe(0)
  })

  it('does not count a daily round left unfinished, or an archive replay', async () => {
    await played('ann', daysAgo(0))
    await played('ann', daysAgo(1), { finished: false })
    await played('ann', daysAgo(2))
    await played('ann', daysAgo(5), { mode: 'archive', on: daysAgo(1) })

    expect((await stats()).streak).toBe(1)
  })

  it('is none for a guest', async () => {
    for (const days of [1, 0]) await played('gus', daysAgo(days))

    expect(await stats('gus')).toMatchObject({ streak: null, played: 2 })
  })
})

describe('the other numbers', () => {
  it('are empty for somebody who has finished nothing', async () => {
    await played('ann', today, { finished: false })
    await played('gus', daysAgo(1))

    expect(await stats()).toEqual({
      streak: 0,
      best: null,
      played: 0,
      regionPct: null,
      last: [],
    })
  })

  it('counts each round once, by its first finished play', async () => {
    await played('ann', daysAgo(1), { total: 2000 })
    await played('ann', daysAgo(1), { total: 5000, mode: 'archive', on: today })
    await played('ann', today, { total: 3500 })

    expect(await stats()).toMatchObject({ played: 2, best: 3500 })
  })

  it('lists the last 7 rounds finished, the oldest first', async () => {
    for (let days = 8; days >= 0; days--) await played('ann', daysAgo(days), { total: 1000 + days })

    expect((await stats()).last.map((r) => r.total)).toEqual([
      1006, 1005, 1004, 1003, 1002, 1001, 1000,
    ])
  })

  it('gives the share of guesses in the right region, hinted or not', async () => {
    const playId = await played('ann', today)
    const guessed = [
      // the right region of where it is based, with a hint
      { pinCountry: 'Italy', pinRegion: 'Turin', matchedAnswer: 'base', kmOff: 40, points: 500 },
      // the right region of where it was founded
      { pinCountry: 'Japan', pinRegion: 'Osaka', matchedAnswer: 'origin', kmOff: 30, points: 1000 },
      // within 25 km, over a region border
      { pinCountry: 'Italy', pinRegion: 'Cuneo', matchedAnswer: 'base', kmOff: 20, points: 1000 },
      // the right country only
      { pinCountry: 'Italy', pinRegion: 'Rome', matchedAnswer: 'base', kmOff: 500, points: 717 },
      // no pin
      { pinCountry: null, pinRegion: null, matchedAnswer: null, kmOff: null, points: 0 },
    ] as const
    await db.insert(guesses).values(
      guessed.map((guess, idx) => ({
        ...guess,
        playId,
        userId: 'ann',
        entryId,
        idx,
        shownAt: now,
        guessedAt: now,
      })),
    )

    expect((await stats()).regionPct).toBe(60)
  })

  it('refuses a date that is not today anywhere', async () => {
    await expect(stats('ann', daysAgo(3))).rejects.toThrow('not today anywhere')
  })
})
