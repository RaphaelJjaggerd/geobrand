import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, expect, it } from 'vitest'

import { listArchive } from '~/features/archive/archive.server'
import { guess, nextEntry, startRound } from '~/features/play/plays.server'
import { createDb } from '~/shared/db/client'
import { categories, entries, plays, rounds, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

const db = createDb(databaseUrl())
const map = loadGeo()

const start = new Date('2026-03-10T12:00:00Z')
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000)
const today = '2026-03-10'
const day = '2026-03-07'

const places = [
  { city: 'Turin', lat: 45.070312, lon: 7.686856, country: 'Italy', region: 'Turin' },
  { city: 'Atlanta', lat: 33.749099, lon: -84.390185, country: 'United States', region: 'Georgia' },
  { city: 'Nairobi', lat: -1.283333, lon: 36.816667, country: 'Kenya', region: 'Nairobi' },
  { city: 'Osaka', lat: 34.693725, lon: 135.502254, country: 'Japan', region: 'Osaka' },
  { city: 'Curitiba', lat: -25.427778, lon: -49.273056, country: 'Brazil', region: 'Paraná' },
]

const clean = async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

beforeEach(async () => {
  await clean()
  await db.insert(user).values({ id: 'ann', name: 'ann', email: 'ann@guest.invalid' })
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01', preview: false } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const made = await db
    .insert(entries)
    .values(
      places.map((place, i) => ({
        ...place,
        name: `Entry ${i}`,
        initials: `E${i}`,
        kind: 'brand' as const,
        label: 'Cars',
        category: 'cars',
        tier: 1 as const,
        year: 1900 + i,
      })),
    )
    .returning()
  await db
    .insert(rounds)
    .values({ date: day, number: 7, entryIds: made.map((e) => e.id), source: 'auto' })
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const as = (now: Date) => ({ userId: 'ann', now, map, ipCountry: null })

/** A whole replay of the round, every pin from `pin`, the clock starting at `at` seconds. */
async function playThrough(at: number, pin: (i: number) => { lat: number; lon: number }) {
  const { playId } = await startRound(db, as(later(at)), { mode: 'archive', date: day, today })
  for (let idx = 0; idx < 5; idx++) {
    await nextEntry(db, as(later(at + idx)), { playId })
    await guess(db, as(later(at + idx)), { playId, idx, ...pin(idx) })
  }
  return playId
}

it('keeps the first finished score on the Archive list after a replay', async () => {
  // pins on every answer, then pins in the sea: the totals differ
  const first = await playThrough(0, (i) => places[i]!)
  const replay = await playThrough(100, () => ({ lat: 0, lon: -140 }))
  const totals = await db.select({ id: plays.id, total: plays.total }).from(plays)
  const firstTotal = totals.find((p) => p.id === first)!.total
  expect(firstTotal).toBeGreaterThan(0)
  expect(totals.find((p) => p.id === replay)!.total).toBe(0)

  const { rounds: listed } = await listArchive(
    db,
    { userId: 'ann', now: later(1000) },
    { date: today },
  )

  expect(listed.find((r) => r.date === day)).toMatchObject({ score: firstTotal })
})
