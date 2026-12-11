import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { categories, entries, entryStats, guesses, plays, rounds, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const analytics = () => adminActions.analytics(db, owner)

beforeEach(async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
})

/** Entries 1, 2, 3, ... in the order of the countries given. */
async function addEntries(...countries: string[]) {
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
  await db.insert(entries).values(
    countries.map((country, i) => ({
      name: `Entry ${i + 1}`,
      initials: 'EN',
      kind: 'brand' as const,
      label: 'Food',
      category: 'food',
      tier: 1 as const,
      year: 2000,
      city: 'City',
      lat: 0,
      lon: 0,
      country,
      region: '',
    })),
  )
}

const addUsers = (...ids: string[]) =>
  db.insert(user).values(ids.map((id) => ({ id, name: id, email: `${id}@example.com` })))

type Play = Partial<typeof plays.$inferInsert> & { userId: string | null; at: string }
const addPlays = (...list: Play[]) =>
  db
    .insert(plays)
    .values(
      list.map(({ at, ...rest }) => ({
        mode: 'practice' as const,
        startedAt: new Date(at),
        clientDate: at.slice(0, 10),
        ...rest,
      })),
    )
    .returning({ id: plays.id })

describe('the entries players get right and wrong', () => {
  const stats = (entryId: number, countryPct: number, regionPct: number, count: number) => ({
    entryId,
    plays: count,
    countryPct,
    regionPct,
    avgKm: null,
    updatedAt: owner.now,
  })

  it('ranks them by the share that found the country, then the region, then the guesses', async () => {
    await addEntries('Kenya', 'Ghana', 'Japan', 'Peru', 'Chile')
    await db
      .insert(entryStats)
      .values([
        stats(1, 50, 10, 4),
        stats(2, 90, 20, 10),
        stats(3, 50, 30, 2),
        stats(4, 10, 0, 7),
        stats(5, 50, 10, 8),
      ])

    const { mostRight, mostWrong } = await analytics()

    expect(mostRight.map((e) => e.id)).toEqual([2, 3, 5, 1, 4])
    expect(mostWrong.map((e) => e.id)).toEqual([4, 5, 1, 3, 2])
    expect(mostRight[0]).toEqual({
      id: 2,
      name: 'Entry 2',
      country: 'Ghana',
      guesses: 10,
      countryPct: 90,
      regionPct: 20,
    })
  })

  it('lists ten at each end', async () => {
    await addEntries(...Array.from({ length: 12 }, () => 'Kenya'))
    await db
      .insert(entryStats)
      .values(Array.from({ length: 12 }, (_, i) => stats(i + 1, (i + 1) * 5, 0, 1)))

    const { mostRight, mostWrong } = await analytics()

    expect(mostRight.map((e) => e.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3])
    expect(mostWrong.map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })
})

describe('the countries whose entries players know best', () => {
  it('shares out every filled guess by the country of the entry', async () => {
    await addEntries('Kenya', 'Kenya', 'Japan', 'Peru')
    await addUsers('ann')
    const made = await addPlays(
      { userId: 'ann', at: '2026-03-01T10:00:00Z' },
      { userId: 'ann', at: '2026-03-02T10:00:00Z' },
    )
    const guess = (play: number, idx: number, entryId: number, points: number | null) => ({
      playId: made[play]!.id,
      userId: 'ann',
      entryId,
      idx,
      shownAt: owner.now,
      guessedAt: points === null ? null : owner.now,
      points,
    })
    await db.insert(guesses).values([
      // Kenya, over two entries: 2 of 3 found
      guess(0, 0, 1, 1000),
      guess(0, 1, 2, 100),
      guess(0, 2, 2, 0),
      // Japan: 1 of 1
      guess(0, 3, 3, 500),
      // Peru: 0 of 1; the entry only shown does not count
      guess(0, 4, 4, 0),
      guess(1, 0, 4, null),
    ])

    expect((await analytics()).countries).toEqual([
      { country: 'Japan', guesses: 1, countryPct: 100 },
      { country: 'Kenya', guesses: 3, countryPct: 67 },
      { country: 'Peru', guesses: 1, countryPct: 0 },
    ])
  })
})

describe('the hardest and easiest rounds', () => {
  it('ranks them by the average of their finished daily plays', async () => {
    await addUsers('ann', 'bob', 'cat')
    const made = await db
      .insert(rounds)
      .values(
        [1, 2, 3, 4].map((number) => ({
          number,
          date: `2026-03-0${number}`,
          entryIds: [1, 2, 3, 4, 5],
          source: 'auto' as const,
        })),
      )
      .returning({ id: rounds.id })
    const daily = (userId: string, round: number, total: number, finished = true): Play => ({
      userId,
      at: '2026-03-05T10:00:00Z',
      mode: 'daily',
      roundId: made[round - 1]!.id,
      total,
      finishedAt: finished ? owner.now : null,
    })
    await addPlays(
      daily('ann', 1, 3000),
      daily('bob', 1, 4001),
      daily('ann', 2, 1000),
      // not finished, and a replay from the archive: neither counts
      daily('bob', 2, 5000, false),
      { ...daily('cat', 2, 5000), mode: 'archive' },
      daily('ann', 3, 4500),
      // round 4 has no finished daily play, so it is not listed
      daily('ann', 4, 200, false),
    )

    const { easiestRounds, hardestRounds } = await analytics()

    expect(easiestRounds).toEqual([
      { number: 3, date: '2026-03-03', finished: 1, averageScore: 4500 },
      { number: 1, date: '2026-03-01', finished: 2, averageScore: 3501 },
      { number: 2, date: '2026-03-02', finished: 1, averageScore: 1000 },
    ])
    expect(hardestRounds.map((r) => r.number)).toEqual([2, 1, 3])
  })
})

describe('where players are from', () => {
  it('counts each player once in each country they played from', async () => {
    await addUsers('ann', 'bob', 'cat')
    const from = (userId: string | null, ipCountry: string | null): Play => ({
      userId,
      at: '2026-03-01T10:00:00Z',
      ipCountry,
    })
    await addPlays(
      from('ann', 'KE'),
      from('ann', 'KE'),
      from('bob', 'KE'),
      from('bob', 'GH'),
      from('cat', null),
      // a deleted player's play
      from(null, 'JP'),
    )

    expect((await analytics()).playerCountries).toEqual([
      { country: 'KE', players: 2 },
      { country: 'GH', players: 1 },
      { country: null, players: 1 },
    ])
  })
})

describe('day 1 and day 7 return', () => {
  const play = (userId: string, at: string): Play => ({ userId, at })

  it('counts who played again exactly that many UTC days after their first play', async () => {
    await addUsers('ann', 'bob', 'cat', 'dan', 'eve')
    await addPlays(
      // back the next day, just after midnight, and on day 7
      play('ann', '2026-03-01T23:59:00Z'),
      play('ann', '2026-03-02T00:01:00Z'),
      play('ann', '2026-03-08T12:00:00Z'),
      // twice on the first day, then on day 2: neither return
      play('bob', '2026-03-01T01:00:00Z'),
      play('bob', '2026-03-01T22:00:00Z'),
      play('bob', '2026-03-03T10:00:00Z'),
      // day 7 only
      play('cat', '2026-03-02T10:00:00Z'),
      play('cat', '2026-03-09T10:00:00Z'),
      // first played on 8 March: day 1 is over, day 7 has not come
      play('dan', '2026-03-08T10:00:00Z'),
      play('dan', '2026-03-09T10:00:00Z'),
      // first played yesterday: day 1 is today, which is not over
      play('eve', '2026-03-09T10:00:00Z'),
      play('eve', '2026-03-10T10:00:00Z'),
    )

    expect((await analytics()).returns).toEqual([
      { day: 1, players: 4, returned: 2 },
      { day: 7, players: 3, returned: 2 },
    ])
  })

  it('leaves out players who first played more than 90 days ago', async () => {
    await addUsers('old', 'edge')
    await addPlays(
      // 91 days before 10 March, and 90 days before it
      play('old', '2025-12-09T10:00:00Z'),
      play('old', '2025-12-10T10:00:00Z'),
      play('edge', '2025-12-10T10:00:00Z'),
    )

    expect((await analytics()).returns).toEqual([
      { day: 1, players: 1, returned: 0 },
      { day: 7, players: 1, returned: 0 },
    ])
  })
})

describe('with nothing played', () => {
  it('has empty lists and no one to return', async () => {
    expect(await analytics()).toEqual({
      mostRight: [],
      mostWrong: [],
      countries: [],
      easiestRounds: [],
      hardestRounds: [],
      playerCountries: [],
      returns: [
        { day: 1, players: 0, returned: 0 },
        { day: 7, players: 0, returned: 0 },
      ],
    })
  })
})
