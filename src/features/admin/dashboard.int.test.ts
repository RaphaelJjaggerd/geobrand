import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import {
  categories,
  contestMembers,
  contests,
  entitlements,
  entries,
  guesses,
  payments,
  plays,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

// a 7 day range is 2026-03-04 to 2026-03-10; the 7 days before it are 2026-02-25 to 2026-03-03
const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const read = async (days: 7 | 30 | 90 = 7) =>
  (await adminActions.analytics(db, owner, 'daily', days)).dashboard

beforeEach(async () => {
  await db.execute(
    sql`truncate contests, payments, guesses, plays, entries, categories restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  await db
    .insert(user)
    .values(
      ['ann', 'bob', 'cat', 'dan'].map((id) => ({ id, name: id, email: `${id}@example.com` })),
    )
})

type Play = Partial<typeof plays.$inferInsert> & { userId: string; at: string }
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

const headline = (d: Awaited<ReturnType<typeof read>>, key: string) =>
  d.headlines.find((h) => h.key === key)!

describe('the dashboard headline numbers', () => {
  it('count the range and give the change against the range before', async () => {
    await addPlays(
      // before the range: ann (twice), bob
      { userId: 'ann', at: '2026-02-26T10:00:00Z' },
      { userId: 'ann', at: '2026-02-27T10:00:00Z', mode: 'practice' },
      { userId: 'bob', at: '2026-03-01T10:00:00Z' },
      // in the range: ann again (returning), cat and dan (new), cat twice
      { userId: 'ann', at: '2026-03-04T00:00:00Z' },
      { userId: 'cat', at: '2026-03-06T10:00:00Z' },
      { userId: 'cat', at: '2026-03-07T10:00:00Z', mode: 'places' },
      { userId: 'dan', at: '2026-03-10T11:00:00Z' },
      // outside both ranges, and after now's day: counted nowhere
      { userId: 'bob', at: '2026-02-24T23:59:59Z' },
      { userId: 'bob', at: '2026-03-11T00:00:00Z' },
    )
    const plusOf = await db
      .insert(entitlements)
      .values(
        ['cat', 'dan', 'ann', 'bob'].map((userId) => ({
          userId,
          kind: 'monthly' as const,
          provider: 'stripe' as const,
          providerRef: `sub_${userId}`,
        })),
      )
      .returning({ id: entitlements.id, userId: entitlements.userId })
    const plus = (userId: string) => plusOf.find((e) => e.userId === userId)!.id
    await db.insert(payments).values([
      {
        userId: 'cat',
        provider: 'stripe',
        providerRef: 'a',
        amount: 500,
        currency: 'USD',
        kind: 'monthly',
        entitlementId: plus('cat'),
        createdAt: new Date('2026-03-08T10:00:00Z'),
      },
      {
        userId: 'dan',
        provider: 'stripe',
        providerRef: 'b',
        amount: 500,
        currency: 'USD',
        kind: 'monthly',
        entitlementId: plus('dan'),
        createdAt: new Date('2026-03-09T10:00:00Z'),
      },
      {
        userId: 'ann',
        provider: 'stripe',
        providerRef: 'c',
        amount: 500,
        currency: 'USD',
        kind: 'monthly',
        entitlementId: plus('ann'),
        createdAt: new Date('2026-03-01T10:00:00Z'),
      },
      // a renewal of ann's Plus in the range, and of cat's: not starts
      {
        userId: 'ann',
        provider: 'stripe',
        providerRef: 'c2',
        amount: 500,
        currency: 'USD',
        kind: 'monthly',
        entitlementId: plus('ann'),
        createdAt: new Date('2026-03-05T10:00:00Z'),
      },
      {
        userId: 'cat',
        provider: 'stripe',
        providerRef: 'a2',
        amount: 500,
        currency: 'USD',
        kind: 'monthly',
        entitlementId: plus('cat'),
        createdAt: new Date('2026-03-09T10:00:00Z'),
      },
      // a first payment in the range that was refunded: not a start
      {
        userId: 'bob',
        provider: 'stripe',
        providerRef: 'e',
        amount: 500,
        currency: 'USD',
        kind: 'monthly',
        entitlementId: plus('bob'),
        status: 'refunded',
        createdAt: new Date('2026-03-06T10:00:00Z'),
      },
      // a grant by hand is not a start
      {
        userId: 'bob',
        provider: 'admin',
        providerRef: 'd',
        amount: 0,
        currency: 'USD',
        kind: 'lifetime',
        createdAt: new Date('2026-03-08T10:00:00Z'),
      },
    ])

    const d = await read()

    expect(d).toMatchObject({ days: 7, from: '2026-03-04', to: '2026-03-10' })
    // players: ann, cat, dan now; ann, bob before
    expect(headline(d, 'players')).toMatchObject({ value: 3, before: 2, change: 50 })
    // plays: 4 now; 3 before
    expect(headline(d, 'plays')).toMatchObject({ value: 4, before: 3, change: 33 })
    // new: cat, dan now; only ann before (bob's first play is older than that range)
    expect(headline(d, 'newPlayers')).toMatchObject({ value: 2, before: 1, change: 100 })
    // returning: ann, of 3 now; bob, of 2 before
    // a share's change is in points: 33 against 50
    expect(headline(d, 'returningShare')).toMatchObject({ value: 33, before: 50, change: -17 })
    expect(headline(d, 'plusStarts')).toMatchObject({ value: 2, before: 1, change: 100 })
  })

  it('have no change where there was nothing before, and no share with no players', async () => {
    const d = await read()

    expect(d.headlines.map((h) => [h.key, h.value, h.change])).toEqual([
      ['players', 0, null],
      ['plays', 0, null],
      ['newPlayers', 0, null],
      ['returningShare', null, null],
      ['plusStarts', 0, null],
    ])
    expect(d.daily).toHaveLength(7)
    expect(d.daily.every((day) => day.players === 0 && day.plays === 0)).toBe(true)
  })

  it('follow the range chosen', async () => {
    await addPlays(
      { userId: 'ann', at: '2026-03-10T10:00:00Z' },
      { userId: 'bob', at: '2026-02-20T10:00:00Z' },
    )

    expect(headline(await read(7), 'players').value).toBe(1)
    expect(headline(await read(30), 'players').value).toBe(2)
    expect((await read(90)).daily).toHaveLength(90)
  })
})

describe('the dashboard daily series and panels', () => {
  it('gives players and plays for each day, a zero for a quiet one', async () => {
    await addPlays(
      { userId: 'ann', at: '2026-03-05T10:00:00Z' },
      { userId: 'ann', at: '2026-03-05T11:00:00Z', mode: 'practice' },
      { userId: 'bob', at: '2026-03-05T12:00:00Z' },
    )

    const d = await read()

    expect(d.daily.find((day) => day.date === '2026-03-05')).toEqual({
      date: '2026-03-05',
      players: 2,
      plays: 3,
    })
    expect(d.daily.find((day) => day.date === '2026-03-06')).toEqual({
      date: '2026-03-06',
      players: 0,
      plays: 0,
    })
    expect(d.daily[0]!.date).toBe('2026-03-04')
    expect(d.daily.at(-1)!.date).toBe('2026-03-10')
  })

  it('lists countries, devices and modes by their share of the largest, and contests by joins', async () => {
    await addPlays(
      { userId: 'ann', at: '2026-03-05T10:00:00Z', ipCountry: 'IS', device: 'phone' },
      { userId: 'bob', at: '2026-03-05T10:00:00Z', ipCountry: 'IS', device: 'phone' },
      {
        userId: 'cat',
        at: '2026-03-05T10:00:00Z',
        ipCountry: 'NZ',
        device: 'desktop',
        mode: 'practice',
      },
      { userId: 'dan', at: '2026-03-05T10:00:00Z' },
    )
    const [contest] = await db
      .insert(contests)
      .values({
        code: 'ABC',
        partnerName: 'Cafe',
        prize: 'Coffee',
        country: 'IS',
        city: 'Reykjavik',
        firstDay: '2026-03-01',
        lastDay: '2026-03-31',
        winnersPerDay: 1,
        claimDays: 3,
        terms: 'None',
      })
      .returning()
    await db.insert(contestMembers).values([
      { contestId: contest!.id, userId: 'ann', joinedAt: new Date('2026-03-06T10:00:00Z') },
      { contestId: contest!.id, userId: 'bob', joinedAt: new Date('2026-03-06T10:00:00Z') },
      { contestId: contest!.id, userId: 'cat', joinedAt: new Date('2026-02-01T10:00:00Z') },
    ])

    const d = await read()

    expect(d.countries).toEqual([
      { code: 'IS', count: 2, share: 1 },
      { code: 'NZ', count: 1, share: 0.5 },
      { code: null, count: 1, share: 0.5 },
    ])
    expect(d.devices).toEqual([
      { device: 'phone', count: 2, share: 1 },
      { device: 'desktop', count: 1, share: 0.5 },
      { device: null, count: 1, share: 0.5 },
    ])
    expect(d.modes).toEqual([
      { mode: 'daily', count: 3, share: 1 },
      { mode: 'practice', count: 1, share: 1 / 3 },
    ])
    expect(d.contests).toEqual([{ id: contest!.id, name: 'Cafe', count: 2, share: 1 }])
  })
})

describe('players in a round now', () => {
  async function addEntry() {
    await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
    await db.insert(entries).values({
      name: 'Entry',
      initials: 'EN',
      kind: 'brand',
      label: 'Food',
      category: 'food',
      tier: 1,
      year: 2000,
      city: 'City',
      lat: 0,
      lon: 0,
      country: 'IS',
      region: '',
    })
  }
  const shown = (playId: number, userId: string, shownAt: string) =>
    db.insert(guesses).values({ playId, userId, entryId: 1, idx: 0, shownAt: new Date(shownAt) })

  it('counts open plays that moved in the last ten minutes, one per player', async () => {
    await addEntry()
    const [recent, recentToo, stale, finished] = await addPlays(
      { userId: 'ann', at: '2026-03-10T11:00:00Z' },
      { userId: 'ann', at: '2026-03-10T11:01:00Z', mode: 'practice' },
      { userId: 'bob', at: '2026-03-10T11:00:00Z' },
      { userId: 'cat', at: '2026-03-10T11:00:00Z', finishedAt: new Date('2026-03-10T11:55:00Z') },
    )
    await shown(recent!.id, 'ann', '2026-03-10T11:55:00Z')
    await shown(recentToo!.id, 'ann', '2026-03-10T11:56:00Z')
    await shown(stale!.id, 'bob', '2026-03-10T11:30:00Z')
    await shown(finished!.id, 'cat', '2026-03-10T11:56:00Z')

    expect((await read()).playingNow).toBe(1)
  })
})
