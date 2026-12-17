// The player's views of contests (PRD §3.15): their places, the Contests page lists, and the
// warning before a hint that counts 0.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { contestPage, hintWarning, myContests } from '~/features/contests/contests.server'
import { createDb } from '~/shared/db/client'
import {
  categories,
  contestMembers,
  contests,
  entries,
  guesses,
  plays,
  rounds,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

const db = createDb(databaseUrl())
const now = new Date('2026-04-03T12:00:00Z')
const DAY = '2026-04-03'

const clean = async () => {
  await db.execute(
    sql`truncate contest_members, contests, guesses, plays, rounds, entries, categories restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
}

let entryId: number
let roundId: number

const contest = (code: string, country: string, partnerName: string) =>
  db.insert(contests).values({
    code,
    partnerName,
    prize: 'A voucher',
    country,
    city: 'Nairobi',
    firstDay: '2026-04-01',
    lastDay: '2026-04-07',
    winnersPerDay: 1,
    claimDays: 14,
    terms: 'Entry is free.',
  })

beforeEach(async () => {
  await clean()
  await contest('JAVA24', 'KE', 'Java House')
  await contest('KENYA2', 'KE', 'Kenya Cafe')
  await contest('UGANDA', 'UG', 'Kampala Cafe')
  await db.insert(user).values(
    ['ann', 'bob', 'cat'].map((id) => ({
      id,
      name: id,
      nickname: id,
      email: `${id}@example.com`,
      emailVerified: true,
    })),
  )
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
      lat: 45.07,
      lon: 7.68,
      country: 'Italy',
      region: 'Turin',
    })
    .returning()
  entryId = entry!.id
  const [round] = await db
    .insert(rounds)
    .values({ date: DAY, number: 1, entryIds: [entryId], source: 'auto' })
    .returning()
  roundId = round!.id
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const join = (contestId: number, userId: string, at = '2026-04-03T06:00:00Z') =>
  db.insert(contestMembers).values({ contestId, userId, joinedAt: new Date(at) })

type Row = { points: number; hinted?: boolean; ad?: boolean }

/** A daily play of the round, one guess row each; `finished` plays are ranked. */
async function play(
  userId: string,
  rows: Row[],
  finished = true,
  started = '2026-04-03T08:00:00Z',
) {
  const [made] = await db
    .insert(plays)
    .values({
      userId,
      roundId,
      mode: 'daily',
      startedAt: new Date(started),
      finishedAt: finished ? new Date('2026-04-03T08:05:00Z') : null,
      total: rows.reduce((a, r) => a + r.points, 0),
      clientDate: DAY,
    })
    .returning()
  await db.insert(guesses).values(
    rows.map((r, idx) => ({
      playId: made!.id,
      userId,
      entryId,
      idx,
      shownAt: new Date(started),
      guessedAt: finished ? new Date(started) : null,
      points: finished ? r.points : null,
      hinted: !!r.hinted,
      adGrantedAt: r.ad ? new Date(started) : null,
    })),
  )
  return made!.id
}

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
    await join(2, 'ann')
    await db
      .update(contestMembers)
      .set({ disqualifiedAt: now, disqualifiedReason: 'cheated' })
      .where(sql`contest_id = 2`)
    const playId = await open('ann', [{ points: 0, hinted: true }, { points: 0 }])

    expect(await hintWarning(db, { userId: 'ann' }, { playId, idx: 1 })).toEqual({ contests: [] })
  })

  it('does not read another player’s play', async () => {
    await join(1, 'ann')
    const playId = await open('ann', [{ points: 0, hinted: true }, { points: 0 }])

    expect(await hintWarning(db, { userId: 'bob' }, { playId, idx: 1 })).toEqual({ contests: [] })
  })
})
