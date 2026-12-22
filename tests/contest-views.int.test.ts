// The player's views of contests (PRD §3.15): their places, the Contests page lists, and the
// warning before a hint that counts 0.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import { contestPage, hintWarning, myContests } from '~/features/contests/contests.server'
import { createDb } from '~/shared/db/client'
import { databaseUrl } from '~/shared/db/url'

import { launched, removeSettings } from './setup/launched'
import { contestFixture, type Row } from './setup/contest-fixture'

const db = createDb(databaseUrl())
const fx = contestFixture(databaseUrl())
const now = new Date('2026-04-03T12:00:00Z')
const DAY = '2026-04-03'

let entryId: number
let roundId: number
// the contests made, so a test reads them as 1, 2 and 3
let made: number[] = []

beforeEach(async () => {
  await launched(db)
  const one = (code: string, country: string, partnerName: string) =>
    fx.contest({
      code,
      country,
      partnerName,
      prize: 'A voucher',
      firstDay: '2026-04-01',
      lastDay: '2026-04-07',
      winnersPerDay: 1,
    })
  made = [
    await one('JAVA24', 'KE', 'Java House'),
    await one('KENYA2', 'KE', 'Kenya Cafe'),
    await one('UGANDA', 'UG', 'Kampala Cafe'),
  ]
  for (const id of ['ann', 'bob', 'cat']) await fx.user(id)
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

const join = (n: number, userId: string, at = '2026-04-03T06:00:00Z') =>
  fx.join(made[n - 1]!, userId, { at })

/** A daily play of the round, one guess row each; `finished` plays are ranked. */
const play = (userId: string, rows: Row[], finished = true, started = '2026-04-03T08:00:00Z') =>
  fx.play({
    userId,
    roundId,
    entryId,
    rows,
    clientDate: DAY,
    started,
    finished: finished ? '2026-04-03T08:05:00Z' : false,
  })

describe('the places and the Contests page lists', () => {
  it('gives the asker their place on each contest board they are on', async () => {
    await join(1, 'ann')
    await join(1, 'bob')
    await join(2, 'ann')
    await play('ann', [{ points: 500 }])
    await play('bob', [{ points: 900 }])

    const { mine } = await myContests(db, { userId: 'ann', now }, 'KE')

    expect(mine.map((c) => [c.partnerName, c.place])).toEqual([
      ['Java House', 2],
      ['Kenya Cafe', 1],
    ])
  })

  it('lists the open contests of the asker’s country they are not in, and no other country’s', async () => {
    await join(1, 'ann')

    const kenya = await myContests(db, { userId: 'ann', now }, 'KE')
    expect(kenya.open.map((c) => c.partnerName)).toEqual(['Kenya Cafe'])
    expect(
      (await myContests(db, { userId: 'ann', now }, 'UG')).open.map((c) => c.partnerName),
    ).toEqual(['Kampala Cafe'])
    expect((await myContests(db, { userId: 'ann', now }, null)).open).toEqual([])
  })

  it('has no place for a member who has not finished the round, and none for a contest that is over', async () => {
    await join(1, 'ann')
    expect((await myContests(db, { userId: 'ann', now }, 'KE')).mine[0]?.place).toBeNull()

    await play('ann', [{ points: 100 }])
    const over = new Date('2026-04-09T12:00:00Z')
    const [after] = (await myContests(db, { userId: 'ann', now: over }, 'KE')).mine
    expect(after?.ended).toBe(true)
  })
})

describe('an ad hint on the board', () => {
  it('counts 0 even when it came before the free hint, and the free hint still counts', async () => {
    await join(1, 'ann')
    // entry 0 had an ad hint, entry 3 the free hint
    await play('ann', [
      { points: 400, hinted: true, ad: true },
      { points: 300 },
      { points: 200 },
      { points: 100, hinted: true },
    ])

    const found = (await contestPage(db, null, 'JAVA24', now))?.board
    expect(found?.top[0]?.total).toBe(300 + 200 + 100)
  })
})

describe('the warning before a hint that counts 0', () => {
  const open = (userId: string, rows: Row[], started?: string) => play(userId, rows, false, started)

  it('names the contests where this entry would count 0, once the free hint is taken', async () => {
    await join(1, 'ann')
    await join(2, 'ann')
    const playId = await open('ann', [{ points: 0, hinted: true }, { points: 0 }])

    expect(await hintWarning(db, { userId: 'ann' }, { playId, idx: 1 })).toEqual({
      contests: ['Java House', 'Kenya Cafe'],
    })
  })

  it('says nothing for the free hint, for an entry already hinted, or for a non-member', async () => {
    await join(1, 'ann')
    const first = await open('ann', [{ points: 0 }, { points: 0 }])
    expect(await hintWarning(db, { userId: 'ann' }, { playId: first, idx: 0 })).toEqual({
      contests: [],
    })
    const second = await open('bob', [{ points: 0, hinted: true }, { points: 0 }])
    expect(await hintWarning(db, { userId: 'bob' }, { playId: second, idx: 1 })).toEqual({
      contests: [],
    })
    await join(1, 'cat')
    const hinted = await open('cat', [
      { points: 0, hinted: true },
      { points: 0, hinted: true },
    ])
    expect(await hintWarning(db, { userId: 'cat' }, { playId: hinted, idx: 1 })).toEqual({
      contests: [],
    })
  })

  it('leaves out a contest joined after the play started, or where the player is disqualified', async () => {
    await join(1, 'ann', '2026-04-03T09:00:00Z')
    await fx.join(made[1]!, 'ann', { out: { at: now, reason: 'cheated' } })
    const playId = await open('ann', [{ points: 0, hinted: true }, { points: 0 }])

    expect(await hintWarning(db, { userId: 'ann' }, { playId, idx: 1 })).toEqual({ contests: [] })
  })

  it('does not read another player’s play', async () => {
    await join(1, 'ann')
    const playId = await open('ann', [{ points: 0, hinted: true }, { points: 0 }])

    expect(await hintWarning(db, { userId: 'bob' }, { playId, idx: 1 })).toEqual({ contests: [] })
  })
})
