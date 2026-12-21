// Preview days (PRD §3.15): a day before the Round 1 date has no number and is not in the archive.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { listArchive } from '~/features/archive/archive.server'
import { playResult, startRound, todayStatus } from '~/features/play/plays.server'
import { createRoom } from '~/features/rooms/rooms.server'
import { createDb } from '~/shared/db/client'
import { categories, entries, entitlements, rounds, settings, user } from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

const db = createDb(databaseUrl())
const map = loadGeo()

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const yesterday = '2026-03-09'
const before = '2026-03-07'
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const ann = { userId: 'ann', now, map, ipCountry: null }

const clean = async () => {
  await db.execute(
    sql`truncate audit_log, rooms, guesses, plays, rounds, entries, categories, settings, entitlements restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
}

/** Saves the Round 1 date as the Settings screen does, which renumbers every round. */
const round1 = (round1Date: string) =>
  adminActions.saveSettings(db, owner, {
    ...DEFAULT_SETTINGS,
    round1Date,
    preview: false,
    flags: { ...DEFAULT_SETTINGS.flags, rooms: true },
  })

beforeEach(async () => {
  await clean()
  await db.insert(user).values([
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
    { id: 'ann', name: 'Ann', email: 'ann@example.com' },
  ])
  await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01', preview: false } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const made = await db
    .insert(entries)
    .values(
      [1, 2, 3, 4, 5].map((i) => ({
        name: `Entry ${i}`,
        initials: `E${i}`,
        kind: 'brand' as const,
        label: 'Cars',
        category: 'cars',
        tier: 1 as const,
        year: 1900 + i,
        city: 'Nairobi',
        lat: -1.28,
        lon: 36.82,
        country: 'Kenya',
        region: 'Nairobi',
      })),
    )
    .returning()
  const entryIds = made.map((e) => e.id)
  await db.insert(rounds).values(
    [before, yesterday, today].map((date) => ({
      date,
      number: Number(date.slice(8)),
      entryIds,
      source: 'auto' as const,
    })),
  )
  clearSettingsCache()
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const status = () => todayStatus(db, ann, { date: today })
const listed = async () => (await listArchive(db, ann, { date: today })).rounds
const replay = () => startRound(db, ann, { mode: 'archive', date: before, today })

const pastRoom = () =>
  createRoom(
    db,
    ann,
    { mode: 'brands', size: 4, roundSpec: { kind: 'daily', date: before } },
    { secret: 'preview_days_test_only', wsUrl: 'ws://rooms.test' },
  )

describe('with the Round 1 date ahead', () => {
  beforeEach(() => round1('2026-03-15'))

  it("gives today's round no number, on Today and on its result", async () => {
    expect(await status()).toEqual({ finished: false, roundNumber: 'Preview', used: false })
    const { playId } = await startRound(db, ann, { mode: 'daily', date: today })
    expect(await playResult(db, ann, { playId })).toMatchObject({ roundNumber: 'Preview' })
  })

  it('lists no Preview day in the archive, and replays none', async () => {
    expect(await listed()).toEqual([])
    await expect(replay()).rejects.toThrow('There is no round for that day')
  })

  it('offers no Preview day to a room', async () => {
    await expect(pastRoom()).rejects.toThrow('There is no round on that day')
  })
})

describe('with the Round 1 date moved back', () => {
  beforeEach(async () => {
    await round1('2026-03-15')
    await round1('2026-03-01')
  })

  it('numbers the day and lists it', async () => {
    expect(await status()).toEqual({ finished: false, roundNumber: 10, used: false })
    expect((await listed()).map((r) => [r.date, r.number])).toEqual([
      [yesterday, 9],
      [before, 7],
    ])
    expect(await replay()).toMatchObject({ idx: 0 })
  })
})

it('counts the Round 1 date as round 1 and the day before it as a Preview day', async () => {
  await round1(today)

  expect(await status()).toMatchObject({ roundNumber: 1 })
  expect(await listed()).toEqual([])
})
