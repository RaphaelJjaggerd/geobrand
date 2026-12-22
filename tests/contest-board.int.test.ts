// The contest day board (PRD §3.15): who is counted, how an extra hint counts, the tie-break, and
// that the day follows the contest country's midnight.
import { eq, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import { capitalZone } from '~/core/country-zones'
import { contestPage, joinContest, runningContests } from '~/features/contests/contests.server'
import { createDb } from '~/shared/db/client'
import { contestMembers, plays } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { launched, removeSettings } from './setup/launched'
import { contestFixture } from './setup/contest-fixture'

const db = createDb(databaseUrl())
const fx = contestFixture(databaseUrl())
// 15:00 in Nairobi on 3 April, 12:00 UTC
const now = new Date('2026-04-03T12:00:00Z')
const DAY = '2026-04-03'

let contestId: number
let entryId: number
let roundId: number

beforeEach(async () => {
  await launched(db)
  contestId = await fx.contest({ firstDay: '2026-04-01', lastDay: '2026-04-07' })
  for (const id of ['ann', 'bob', 'cat', 'dan']) await fx.user(id)
  ;({ roundId, entryId } = await fx.round(DAY))
})

afterEach(async () => {
  await removeSettings(db)
  await fx.remove()
})

afterAll(async () => {
  await fx.end()
  await db.$client.end()
})

const joined = (userId: string, at = '2026-04-03T06:00:00Z') => fx.join(contestId, userId, { at })

/** A finished daily play of the round with one guess per number in `points`; `hinted` marks entries. */
const played = (
  userId: string,
  points: number[],
  {
    hinted = [] as number[],
    started = '2026-04-03T08:00:00Z',
    finished = '2026-04-03T08:05:00Z',
  } = {},
) =>
  fx.play({
    userId,
    roundId,
    entryId,
    clientDate: DAY,
    started,
    finished,
    rows: points.map((p, idx) => ({ points: p, hinted: hinted.includes(idx) })),
  })

const board = async (at = now, asker: string | null = null) =>
  (await contestPage(db, asker ? { userId: asker, now: at } : null, 'JAVA24', at))?.board

describe('the contest day board', () => {
  it('ranks members by their daily total, highest first', async () => {
    for (const id of ['ann', 'bob']) await joined(id)
    await played('ann', [1000, 500])
    await played('bob', [1000, 1000])

    expect((await board())?.top.map((r) => [r.rank, r.nickname, r.total])).toEqual([
      [1, 'bob', 2000],
      [2, 'ann', 1500],
    ])
  })

  it('leaves off a play started before the player joined', async () => {
    await joined('ann', '2026-04-03T09:00:00Z')
    await played('ann', [1000], { started: '2026-04-03T08:00:00Z' })

    expect((await board())?.top).toEqual([])
  })

  it('leaves off a player who is not a member, and one who is disqualified', async () => {
    await joined('ann')
    await joined('bob')
    await db
      .update(contestMembers)
      .set({ disqualifiedAt: now, disqualifiedReason: 'cheated' })
      .where(sql`user_id = 'bob'`)
    await played('ann', [100])
    await played('bob', [900])
    await played('cat', [800])

    expect((await board())?.top.map((r) => r.nickname)).toEqual(['ann'])
  })

  it('counts an entry with an extra hint as 0 and keeps the free hint; the daily score is unchanged', async () => {
    await joined('ann')
    const playId = await played('ann', [500, 400, 300], { hinted: [0, 2] })

    expect((await board())?.top[0]?.total).toBe(500 + 400)
    const [play] = await db.select().from(plays).where(eq(plays.id, playId))
    expect(play?.total).toBe(1200)
  })

  it('gives equal totals to the earlier finish', async () => {
    for (const id of ['ann', 'bob']) await joined(id)
    await played('ann', [700], { finished: '2026-04-03T09:00:00Z' })
    await played('bob', [700], { finished: '2026-04-03T08:30:00Z' })

    expect((await board())?.top.map((r) => r.nickname)).toEqual(['bob', 'ann'])
  })

  it('marks the asker and leaves a guest out of the rows', async () => {
    await joined('ann')
    await played('ann', [100])

    expect((await board(now, 'ann'))?.top[0]?.you).toBe(true)
    expect((await board(now, null))?.top[0]?.you).toBe(false)
  })
})

describe('the contest country keeps the day', () => {
  it('reads the board of the round date in Nairobi, not UTC', async () => {
    await joined('ann', '2026-04-02T00:00:00Z')
    await played('ann', [100])
    // 22:30 UTC on 3 April is 01:30 on 4 April in Nairobi: today's board is the 4th's, empty
    const late = new Date('2026-04-03T22:30:00Z')

    expect((await board(late))?.date).toBe('2026-04-04')
    expect((await board(late))?.top).toEqual([])
    expect((await board(now))?.top).toHaveLength(1)
  })

  it('has no board before the first day, and shows the last day once the contest is over', async () => {
    expect(await board(new Date('2026-03-30T12:00:00Z'))).toBeNull()
    expect((await board(new Date('2026-04-09T12:00:00Z')))?.date).toBe('2026-04-07')
  })

  it('ends a contest at the country midnight, for Join and the landing list', async () => {
    await joined('ann')
    // 21:30 UTC on 7 April is 00:30 on 8 April in Nairobi: over there, still the 7th in UTC-1
    const afterMidnight = new Date('2026-04-07T21:30:00Z')

    expect(await runningContests(db, afterMidnight)).toEqual([])
    await expect(
      joinContest(db, { userId: 'bob', now: afterMidnight }, 'JAVA24', 'KE'),
    ).rejects.toThrow('has ended')
    expect(await runningContests(db, new Date('2026-04-07T20:30:00Z'))).toHaveLength(1)
  })
})

describe('the capital time zones', () => {
  it('are all zones the runtime knows', () => {
    for (const code of ['KE', 'US', 'GB', 'NG', 'ZA', 'IN', 'JP', 'AU', 'BR', 'AD', 'HR']) {
      expect(() => new Intl.DateTimeFormat('en', { timeZone: capitalZone(code) })).not.toThrow()
    }
  })
})
