import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { addDays } from '~/core/dates'
import { createDb } from '~/shared/db/client'
import { entitlements, plays, rounds, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { listArchive } from './archive.server'

const db = createDb(databaseUrl())

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const daysAgo = (n: number) => addDays(today, -n)

const clean = async () => {
  await db.execute(sql`truncate guesses, plays, rounds restart identity`)
  await db.execute(sql`delete from "user"`)
}

beforeEach(async () => {
  await clean()
  await db
    .insert(user)
    .values(['ann', 'bob'].map((id) => ({ id, name: id, email: `${id}@guest.invalid` })))
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

/** Rounds for today and the `days` days before it, and one for tomorrow. Round 100 is today's. */
const made = (days: number) =>
  db.insert(rounds).values(
    Array.from({ length: days + 2 }, (_, i) => ({
      date: daysAgo(i - 1),
      number: 101 - i,
      entryIds: [1, 2, 3, 4, 5],
      source: 'auto' as const,
    })),
  )

async function played(
  userId: string,
  date: string,
  mode: 'daily' | 'archive',
  total: number,
  { finished = true, at = 0 } = {},
) {
  const [round] = (await db.select().from(rounds)).filter((r) => r.date === date)
  const when = new Date(now.getTime() + at * 1000)
  await db.insert(plays).values({
    userId,
    roundId: round!.id,
    mode,
    startedAt: when,
    finishedAt: finished ? when : null,
    total,
    clientDate: date,
  })
}

const list = (input: object = {}, at = now) =>
  listArchive(db, { userId: 'ann', now: at }, { date: today, ...input })

const row = async (date: string) => (await list()).rounds.find((r) => r.date === date)

describe('listArchive', () => {
  it('lists the rounds before today, newest first, with no score before any play', async () => {
    await made(2)

    expect(await list()).toEqual({
      plus: false,
      rounds: [
        { date: daysAgo(1), number: 99, score: null, locked: false, waiting: false },
        { date: daysAgo(2), number: 98, score: null, locked: false, waiting: false },
      ],
      older: null,
    })
  })

  it('locks day 8 and not day 7 without Plus', async () => {
    await made(9)

    expect(await row(daysAgo(7))).toMatchObject({ locked: false })
    expect(await row(daysAgo(8))).toMatchObject({ locked: true })
  })

  it('opens day 8 with an admin entitlement', async () => {
    await made(9)
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })

    const found = await list()

    expect(found.plus).toBe(true)
    expect(found.rounds.filter((r) => r.locked)).toEqual([])
  })

  it('stays locked on an entitlement that has ended, or is somebody else’s', async () => {
    await made(9)
    await db.insert(entitlements).values([
      { userId: 'ann', kind: 'pass30', provider: 'admin', activeUntil: new Date(now.getTime()) },
      { userId: 'bob', kind: 'lifetime', provider: 'admin' },
    ])

    expect(await row(daysAgo(8))).toMatchObject({ locked: true })
  })

  it('marks yesterday as waiting until it has ended everywhere', async () => {
    await made(2)

    const early = await list({}, new Date('2026-03-10T11:00:00Z'))

    expect(early.rounds.map((r) => r.waiting)).toEqual([true, false])
  })

  it('keeps the first finished score after a replay', async () => {
    await made(3)
    await played('ann', daysAgo(3), 'archive', 1000, { finished: false, at: 1 })
    await played('ann', daysAgo(3), 'archive', 2000, { at: 2 })
    await played('ann', daysAgo(3), 'archive', 4000, { at: 3 })

    expect(await row(daysAgo(3))).toMatchObject({ score: 2000 })
  })

  it('shows the daily score over an archive play finished before it', async () => {
    await made(3)
    await played('ann', daysAgo(3), 'archive', 4000, { at: 1 })
    await played('ann', daysAgo(3), 'daily', 1500, { at: 2 })

    expect(await row(daysAgo(3))).toMatchObject({ score: 1500 })
  })

  it('shows no score for an unfinished play or another player’s', async () => {
    await made(3)
    await played('ann', daysAgo(3), 'daily', 900, { finished: false })
    await played('bob', daysAgo(3), 'daily', 4000)

    expect(await row(daysAgo(3))).toMatchObject({ score: null })
  })

  it('pages 30 rounds at a time back to the first', async () => {
    await made(65)

    const first = await list()
    const second = await list({ before: first.older! })
    const third = await list({ before: second.older! })

    expect([first, second, third].map((page) => page.rounds.length)).toEqual([30, 30, 5])
    expect(second.rounds[0]!.date).toBe(daysAgo(31))
    expect(third.rounds.at(-1)!.date).toBe(daysAgo(65))
    expect(third.older).toBeNull()
  })

  it('says there is nothing older when exactly 30 rounds are left', async () => {
    await made(30)

    expect(await list()).toMatchObject({ older: null })
  })

  it('lists nothing from today on, whatever `before` says', async () => {
    await made(2)

    const found = await list({ before: '2027-01-01' })

    expect(found.rounds.map((r) => r.date)).toEqual([daysAgo(1), daysAgo(2)])
  })

  it('refuses a date that is nowhere today', async () => {
    await expect(list({ date: '2026-03-20' })).rejects.toThrow('date')
  })
})
