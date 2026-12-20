import { mkdtempSync } from 'node:fs'
import { utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { enqueueFactcheck } from '~/features/factcheck'
import { createDb } from '~/shared/db/client'
import { categories, dailyStats, entries, plays, reports, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { diskStorage } from '~/shared/platform/storage'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const today = (time: string) => new Date(`2026-03-10T${time}Z`)
const yesterday = new Date('2026-03-09T23:59:59Z')
const tomorrow = new Date('2026-03-11T00:00:00Z')

beforeEach(async () => {
  await db.execute(
    sql`truncate daily_stats, guesses, factchecks,reports, plays, rounds, entries, categories restart identity cascade`,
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

describe('the overview, last backup', () => {
  const file = { bytes: Uint8Array.from([1]), contentType: 'application/gzip' }
  const folder = () => diskStorage(mkdtempSync(path.join(tmpdir(), 'geobrand-backups-')))
  afterEach(() => vi.unstubAllEnvs())

  it('is the time of the newest object under the backup prefix', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geobrand-backups-'))
    const store = diskStorage(dir)
    const stamp = (name: string, day: string) =>
      store.put(name, file).then(() => utimes(path.join(dir, name), new Date(day), new Date(day)))
    // the oldest is written last, and the newest file of all is not a backup
    await stamp('backups-2026-03-10.gz', '2026-03-10T02:00:00Z')
    await stamp('backups-2026-03-09.gz', '2026-03-09T02:00:00Z')
    await stamp('logo.png', '2026-03-11T02:00:00Z')
    vi.stubEnv('BACKUP_PREFIX', 'backups-')

    const { lastBackup } = await adminActions.overview(db, owner, store)

    expect(lastBackup).toEqual({ at: '2026-03-10T02:00:00.000Z', unreadable: false })
  })

  it('says there is none when the bucket holds no backup', async () => {
    vi.stubEnv('BACKUP_PREFIX', 'backups-')
    expect((await adminActions.overview(db, owner, folder())).lastBackup).toEqual({
      at: null,
      unreadable: false,
    })
  })

  it('says the bucket is unreadable, and still loads the page', async () => {
    const broken = { ...folder(), newest: () => Promise.reject(new Error('403')) }

    const overview = await adminActions.overview(db, owner, broken)

    expect(overview.lastBackup).toEqual({ at: null, unreadable: true })
    expect(overview.date).toBe('2026-03-10')
  })
})

const stats = (date: string, over: Partial<typeof dailyStats.$inferInsert> = {}) => ({
  date,
  players: 0,
  newPlayers: 0,
  plays: 0,
  finished: 0,
  avgScore: null,
  signups: 0,
  ...over,
})
const noStats = (date: string) => ({
  date,
  players: null,
  plays: null,
  finishRate: null,
  averageScore: null,
  signups: null,
  plusBuys: null,
  revenueCents: null,
})

describe('the 30 day charts', () => {
  it('show the stored numbers of each of the 30 UTC days before today', async () => {
    await db.insert(dailyStats).values([
      // a day too old, and today
      stats('2026-02-07', { players: 99 }),
      stats('2026-03-10', { players: 99 }),
      // inserted newest first
      stats('2026-03-09', {
        players: 40,
        newPlayers: 12,
        plays: 3,
        finished: 2,
        avgScore: 3100,
        signups: 5,
        plusBuys: 2,
        revenue: 1498,
      }),
      stats('2026-02-08', { players: 7, plays: 8, finished: 8, avgScore: 2500, signups: 1 }),
    ])

    const { days } = await adminActions.overview(db, owner)

    expect(days).toHaveLength(30)
    expect(days[0]).toEqual({
      date: '2026-02-08',
      players: 7,
      plays: 8,
      finishRate: 100,
      averageScore: 2500,
      signups: 1,
      plusBuys: 0,
      revenueCents: 0,
    })
    expect(days[29]).toEqual({
      date: '2026-03-09',
      players: 40,
      plays: 3,
      finishRate: 67,
      averageScore: 3100,
      signups: 5,
      plusBuys: 2,
      revenueCents: 1498,
    })
  })

  it('leave a day with no stored stats empty, not zero', async () => {
    await db.insert(dailyStats).values(stats('2026-03-09', { players: 4 }))

    const { days } = await adminActions.overview(db, owner)

    expect(days[1]).toEqual(noStats('2026-02-09'))
    expect(days[28]).toEqual(noStats('2026-03-08'))
  })

  it('have no finish rate on a day with no plays, and 0 where none was finished', async () => {
    await db.insert(dailyStats).values([stats('2026-03-08'), stats('2026-03-09', { plays: 2 })])

    const { days } = await adminActions.overview(db, owner)

    expect(days[28]).toMatchObject({ players: 0, plays: 0, finishRate: null })
    expect(days[29]).toMatchObject({ plays: 2, finishRate: 0 })
  })
})
