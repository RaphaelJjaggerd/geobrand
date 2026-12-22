import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { PLAY_MODES, type PlayMode as Mode } from '~/core/play-mode'
import { createDb } from '~/shared/db/client'
import { categories, entries, guesses, plays, rounds, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const analytics = (mode?: Mode) => adminActions.analytics(db, owner, mode)

beforeEach(async () => {
  await db.execute(
    sql`truncate guesses, factchecks, reports, plays, rounds, entries, categories restart identity cascade`,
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
        mode: 'daily' as const,
        startedAt: new Date(at),
        clientDate: at.slice(0, 10),
        ...rest,
      })),
    )
    .returning({ id: plays.id })

/** One finished play of the mode by `ann` holding a guess per result: [entryId, points]. */
async function addGuesses(
  mode: Mode,
  ...results: [entryId: number, points: number | null, inRegion?: true][]
) {
  const [made] = await addPlays({ userId: 'ann', at: '2026-03-01T10:00:00Z', mode })
  await db.insert(guesses).values(
    results.map(([entryId, points, inRegion], idx) => ({
      ...(inRegion ? { matchedAnswer: 'base' as const, kmOff: 0 } : {}),
      playId: made!.id,
      userId: 'ann',
      entryId,
      idx,
      shownAt: owner.now,
      guessedAt: points === null ? null : owner.now,
      points,
    })),
  )
}

describe('the entries players get right and wrong', () => {
  it('ranks them by the share that found the country, then the guesses', async () => {
    await addEntries('Kenya', 'Ghana', 'Japan', 'Peru')
    await addUsers('ann')
    await addGuesses(
      'daily',
      // entry 1: 1 of 2; entry 2: 2 of 2; entry 3: 2 of 4, tied with entry 1 and ahead of it on guesses; entry 4: 0 of 1
      [1, 100],
      [1, 0],
      [2, 100, true],
      [2, 50],
      [3, 100],
      [3, 0],
      [3, 0],
      [3, 100],
      [4, 0],
      // shown only: not a guess
      [4, null],
    )

    const { mostRight, mostWrong } = await analytics()

    expect(mostRight.map((e) => e.id)).toEqual([2, 3, 1, 4])
    expect(mostWrong.map((e) => e.id)).toEqual([4, 3, 1, 2])
    expect(mostRight[0]).toEqual({
      id: 2,
      name: 'Entry 2',
      country: 'Ghana',
      guesses: 2,
      countryPct: 100,
      regionPct: 50,
    })
  })

  it('lists ten at each end', async () => {
    await addEntries(...Array.from({ length: 12 }, () => 'Kenya'))
    await addUsers('ann')
    await addGuesses(
      'daily',
      ...Array.from({ length: 12 }, (_, i): [number, number] => [i + 1, i < 6 ? 0 : 100]),
    )

    const { mostRight, mostWrong } = await analytics()

    expect(mostRight).toHaveLength(10)
    expect(mostWrong).toHaveLength(10)
    expect(mostRight.slice(0, 6).every((e) => e.countryPct === 100)).toBe(true)
    expect(mostWrong.slice(0, 6).every((e) => e.countryPct === 0)).toBe(true)
  })
})

describe('the mode', () => {
  it('counts only the chosen mode in every figure, and daily when none is chosen', async () => {
    await addEntries('Kenya', 'Ghana')
    await addUsers('ann', 'bob')
    const made = await db
      .insert(rounds)
      .values([
        { number: 1, date: '2026-03-01', entryIds: [1, 2, 3, 4, 5], source: 'auto' as const },
      ])
      .returning({ id: rounds.id })
    const modes = PLAY_MODES
    const countries = { daily: 'KE', archive: 'GH', practice: 'JP', places: 'PE' }
    for (const [i, mode] of modes.entries()) {
      const [play] = await addPlays({
        userId: i % 2 ? 'bob' : 'ann',
        at: '2026-03-01T10:00:00Z',
        mode,
        // only the daily and archive plays belong to a round, and one daily per round
        ...(mode === 'daily' || mode === 'archive' ? { roundId: made[0]!.id } : {}),
        total: 1000 * (i + 1),
        finishedAt: owner.now,
        ipCountry: countries[mode],
      })
      // each mode's entry is a different one, found or not
      await db.insert(guesses).values({
        playId: play!.id,
        userId: i % 2 ? 'bob' : 'ann',
        entryId: (i % 2) + 1,
        idx: 0,
        shownAt: owner.now,
        guessedAt: owner.now,
        points: i < 2 ? 100 : 0,
      })
    }

    for (const [i, mode] of modes.entries()) {
      const a = await analytics(mode)
      expect(a.mode).toBe(mode)
      expect(a.mostRight.map((e) => e.guesses)).toEqual([1])
      expect(a.mostRight[0]!.countryPct).toBe(i < 2 ? 100 : 0)
      expect(a.countries).toEqual([
        { country: i % 2 ? 'Ghana' : 'Kenya', guesses: 1, countryPct: i < 2 ? 100 : 0 },
      ])
      expect(a.easiestRounds.map((r) => r.averageScore)).toEqual(
        mode === 'daily' || mode === 'archive' ? [1000 * (i + 1)] : [],
      )
      expect(a.playerCountries).toEqual([{ country: countries[mode], players: 1 }])
      // every player's first play of that mode was on 1 March: day 1 is over, none returned
      expect(a.returns).toEqual([
        { day: 1, players: 1, returned: 0 },
        { day: 7, players: 1, returned: 0 },
      ])
    }
    expect(await analytics()).toEqual(await analytics('daily'))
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
    // the dashboard has its own tests (dashboard.int.test.ts)
    expect(await analytics()).toEqual({
      dashboard: expect.anything(),
      mode: 'daily',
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

describe('the Promoters table', () => {
  type Account = Partial<typeof user.$inferInsert> & { id: string; at: string }
  const addAccounts = (...list: Account[]) =>
    db.insert(user).values(
      list.map(({ at, ...rest }) => ({
        name: rest.id,
        email: `${rest.id}@example.com`,
        emailVerified: true,
        createdAt: new Date(at),
        ...rest,
      })),
    )

  it('counts sign-ups and plays of the range by ref, no ref last', async () => {
    await addAccounts(
      { id: 'a1', at: '2026-03-09T10:00:00Z', ref: 'amina' },
      { id: 'a2', at: '2026-03-09T11:00:00Z', ref: 'amina' },
      { id: 'b1', at: '2026-03-04T00:00:00Z', ref: 'brian' },
      { id: 'n1', at: '2026-03-09T12:00:00Z' },
      // before the 7 days, which start on the 4th
      { id: 'b0', at: '2026-03-03T23:59:59Z', ref: 'brian' },
      // not on the list: a guest, an unverified address, an admin, a banned account
      { id: 'g', at: '2026-03-09T12:00:00Z', ref: 'amina', isAnonymous: true },
      { id: 'u', at: '2026-03-09T12:00:00Z', ref: 'amina', emailVerified: false },
      { id: 'o', at: '2026-03-09T12:00:00Z', ref: 'amina', role: 'admin' },
      { id: 'x', at: '2026-03-09T12:00:00Z', ref: 'amina', banned: true },
    )
    await addPlays(
      { userId: 'g', at: '2026-03-09T10:00:00Z', ref: 'amina', mode: 'practice' },
      { userId: 'b0', at: '2026-03-09T10:00:00Z', ref: 'brian' },
      { userId: 'b0', at: '2026-03-10T10:00:00Z', ref: 'brian', mode: 'places' },
      { userId: 'b0', at: '2026-03-03T10:00:00Z', ref: 'brian' },
      { userId: 'n1', at: '2026-03-09T10:00:00Z' },
      // a ref with plays and no sign-up
      { userId: 'g', at: '2026-03-09T10:00:00Z', ref: 'carol', mode: 'places' },
    )
    const { dashboard } = await adminActions.analytics(db, owner, 'daily', 7)
    expect(dashboard.promoters).toEqual([
      { ref: 'amina', signUps: 2, plays: 1 },
      { ref: 'brian', signUps: 1, plays: 2 },
      { ref: 'carol', signUps: 0, plays: 1 },
      { ref: null, signUps: 1, plays: 1 },
    ])
  })

  it('has a no ref row with nothing to count', async () => {
    const { dashboard } = await analytics()
    expect(dashboard.promoters).toEqual([{ ref: null, signUps: 0, plays: 0 }])
  })
})
