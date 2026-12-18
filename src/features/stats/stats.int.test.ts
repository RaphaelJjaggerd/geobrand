import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { addDays } from '~/core/dates'
import { createDb } from '~/shared/db/client'
import { categories, entries, guesses, plays, rounds, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { leaderboard, myStats } from './stats.server'

const db = createDb(databaseUrl())

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const daysAgo = (days: number) => addDays(today, -days)

const clean = async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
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
  {
    total = 3000,
    mode = 'daily' as 'daily' | 'archive',
    finished = true,
    on = date,
    time = '10:00',
  } = {},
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
  const at = new Date(`${on}T${time}:00Z`)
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

/** An account with a nickname, `ban` being its ban columns. */
const account = (
  id: string,
  ban: { banned?: boolean; banReason?: string; banExpires?: Date } = {},
) =>
  db
    .insert(user)
    .values({ id, name: id, nickname: id, email: `${id}@example.com`, isAnonymous: false, ...ban })

const board = (userId = 'ann', date = today) => leaderboard(db, { userId, now }, { date })
const names = async () => (await board()).top.map((row) => row.nickname)

describe("today's leaderboard", () => {
  beforeEach(async () => {
    await db
      .update(user)
      .set({ nickname: 'Ann' })
      .where(sql`${user.id} = 'ann'`)
  })

  it('ranks the scores of the day, highest first, and marks the caller', async () => {
    await account('bea')
    await played('ann', today, { total: 3000 })
    await played('bea', today, { total: 4000 })

    const ann = { rank: 2, nickname: 'Ann', total: 3000, you: true }
    expect(await board()).toEqual({
      top: [{ rank: 1, nickname: 'bea', total: 4000, you: false }, ann],
      own: ann,
      toPlay: false,
    })
  })

  it('never lists a guest', async () => {
    await played('gus', today, { total: 5000 })
    await played('ann', today)

    expect(await names()).toEqual(['Ann'])
    expect(await board('gus')).toMatchObject({ own: null, toPlay: false })
  })

  it('never lists a banned user, until the ban has run out', async () => {
    await account('forever', { banned: true })
    await account('still', { banned: true, banExpires: new Date('2026-03-11T00:00:00Z') })
    await account('over', { banned: true, banExpires: new Date('2026-03-09T00:00:00Z') })
    for (const id of ['forever', 'still', 'over']) await played(id, today, { total: 5000 })
    await played('ann', today)

    expect(await names()).toEqual(['over', 'Ann'])
    expect(await board('forever')).toMatchObject({ own: null, toPlay: false })
  })

  it('shows no ban reason in the leaderboard or the stats, to the banned or to others', async () => {
    await account('bad', { banned: true, banReason: 'Abuse-7731' })
    await account('bea')
    await played('bad', today, { total: 5000 })
    await played('bea', today)
    await played('ann', today)

    const reads = [await board('bad'), await board('bea'), await stats('bad'), await stats('bea')]

    expect(JSON.stringify(reads)).not.toContain('Abuse-7731')
    expect(JSON.stringify(reads)).toContain('bea')
  })

  it('ranks equal totals by the earlier finish', async () => {
    await account('late')
    await account('early')
    await played('late', today, { time: '11:00' })
    await played('early', today, { time: '09:00' })
    await played('ann', today, { time: '10:00' })

    expect(await names()).toEqual(['early', 'Ann', 'late'])
  })

  it('holds only finished daily plays of that day', async () => {
    await account('unfinished')
    await account('replayer')
    await account('yesterday')
    await played('unfinished', today, { finished: false })
    await played('replayer', today, { mode: 'archive' })
    await played('yesterday', daysAgo(1))

    expect(await board()).toEqual({ top: [], own: null, toPlay: true })
  })

  it('gives a caller outside the top 50 their own row', async () => {
    for (let i = 1; i <= 51; i++) {
      await account(`p${i}`)
      await played(`p${i}`, today, { total: 4000 })
    }
    await played('ann', today, { total: 100 })

    const { top, own } = await board()

    expect(top).toHaveLength(50)
    expect(top.some((row) => row.you)).toBe(false)
    expect(own).toEqual({ rank: 52, nickname: 'Ann', total: 100, you: true })
  })

  it('refuses a date that is not today anywhere', async () => {
    await expect(board('ann', daysAgo(3))).rejects.toThrow('not today anywhere')
  })
})
