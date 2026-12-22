// A play carries its player's promoter ref (PRD §3.15).
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { categories, entries, plays, rounds, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { startRound } from './plays.server'

const db = createDb(databaseUrl())
afterAll(async () => {
  await db.execute(
    sql`truncate guesses, reports, plays, rounds, entries, categories restart identity cascade`,
  )
  await db.delete(settings)
  await db.$client.end()
})

const now = new Date('2026-03-10T12:00:00Z')

beforeEach(async () => {
  await db.execute(
    sql`truncate guesses, reports, plays, rounds, entries, categories restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  const json = { round1Date: '2026-01-01', preview: false }
  await db
    .insert(settings)
    .values({ id: 1, json })
    .onConflictDoUpdate({ target: settings.id, set: { json } })
  await db
    .insert(rounds)
    .values({ date: '2026-03-10', number: 1, entryIds: [1, 2, 3, 4, 5], source: 'auto' })
  // what practice picks from: none of yesterday's to tomorrow's rounds, so not ids 1 to 5
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  await db.insert(entries).values(
    Array.from({ length: 10 }, (_, i) => ({
      name: `Entry ${i}`,
      initials: `E${i}`,
      kind: 'brand' as const,
      label: 'Cars',
      category: 'cars',
      tier: ([1, 1, 2, 2, 3] as const)[i % 5]!,
      year: 1900,
      city: 'Nairobi',
      lat: -1.283333,
      lon: 36.816667,
      country: 'Kenya',
      region: 'Nairobi',
      status: 'live' as const,
    })),
  )
})

const daily = { mode: 'daily', date: '2026-03-10' }

async function playAs(account: string | null, cookie: string | null, input: object = daily) {
  await db.insert(user).values({ id: 'ann', name: 'ann', email: 'ann@example.com', ref: account })
  await startRound(db, { userId: 'ann', now, ipCountry: null, ref: cookie }, input)
  const [play] = await db.select({ ref: plays.ref }).from(plays)
  return play!.ref
}

describe('the ref on a play', () => {
  it('is the account’s, before the cookie’s', async () => {
    expect(await playAs('amina', 'brian')).toBe('amina')
  })

  it('is the cookie’s where the account has none', async () => {
    expect(await playAs(null, 'brian')).toBe('brian')
  })

  // practice and places are made by another insert than the daily play
  it.each(['practice', 'places'])('is on a %s play too', async (mode) => {
    expect(await playAs(null, 'brian', { mode, today: '2026-03-10' })).toBe('brian')
  })

  it('is none without either', async () => {
    expect(await playAs(null, null)).toBeNull()
  })
})
