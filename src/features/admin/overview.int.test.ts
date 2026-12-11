import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { enqueueFactcheck } from '~/features/factcheck'
import { createDb } from '~/shared/db/client'
import { categories, entries, plays, reports, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const today = (time: string) => new Date(`2026-03-10T${time}Z`)
const yesterday = new Date('2026-03-09T23:59:59Z')
const tomorrow = new Date('2026-03-11T00:00:00Z')

beforeEach(async () => {
  await db.execute(
    sql`truncate guesses, factchecks, reports, plays, rounds, entries, categories restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
})

const person = (id: string, createdAt: Date, isAnonymous = false) => ({
  id,
  name: id,
  email: `${id}@example.com`,
  isAnonymous,
  createdAt,
})
const play = (userId: string, startedAt: Date, total: number, finished: boolean) => ({
  userId,
  mode: 'practice' as const,
  startedAt,
  finishedAt: finished ? startedAt : null,
  total,
  clientDate: startedAt.toISOString().slice(0, 10),
})

async function fixture() {
  await db.insert(user).values([
    // two sign-ups today; a guest today and an account from yesterday are not sign-ups today
    person('ann', today('00:00:00')),
    person('bob', today('09:00:00')),
    person('cat', yesterday),
    person('guest', today('10:00:00'), true),
  ])
  await db.insert(plays).values([
    // today: 4 plays by 3 players, 3 finished, averaging 3,000
    play('ann', today('00:00:00'), 4000, true),
    play('ann', today('08:00:00'), 3000, true),
    play('bob', today('09:00:00'), 2000, true),
    play('guest', today('23:59:59'), 900, false),
    // not today
    play('cat', yesterday, 5000, true),
    play('cat', tomorrow, 5000, true),
  ])
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
  await db.insert(entries).values({
    name: 'Safaricom',
    initials: 'SA',
    kind: 'brand',
    label: 'Phones',
    category: 'food',
    tier: 1,
    year: 1997,
    city: 'Nairobi',
    lat: -1.29,
    lon: 36.82,
    country: 'Kenya',
    region: 'Nairobi',
  })
  const report = (userId: string, status: 'open' | 'fixed' | 'rejected') => ({
    entryId: 1,
    userId,
    reason: 'country' as const,
    status,
    clientDate: '2026-03-09',
  })
  await db
    .insert(reports)
    .values([report('ann', 'open'), report('bob', 'open'), report('cat', 'fixed')])
}

describe('the overview', () => {
  it('counts the UTC day it is asked on', async () => {
    await fixture()

    expect(await adminActions.overview(db, owner)).toMatchObject({
      date: '2026-03-10',
      players: 3,
      plays: 4,
      finished: 3,
      averageScore: 3000,
      signups: 2,
      openReports: 2,
      // payments arrive with 6.2
      plusBuys: 0,
      revenueCents: 0,
    })
  })

  it('has no average on a day with no finished play', async () => {
    expect(await adminActions.overview(db, owner)).toMatchObject({
      players: 0,
      plays: 0,
      finished: 0,
      averageScore: null,
    })
  })

  it('shows the database size and the jobs in the queue', async () => {
    await enqueueFactcheck(databaseUrl(), {})
    await db.execute(sql`delete from pgboss.job`)
    await enqueueFactcheck(databaseUrl(), {})
    await enqueueFactcheck(databaseUrl(), {})

    const { databaseBytes, jobs } = await adminActions.overview(db, owner)

    expect(databaseBytes).toBeGreaterThan(1_000_000)
    expect(jobs).toEqual([{ queue: 'factcheck', waiting: 2, active: 0, failed: 0 }])
  })
})
