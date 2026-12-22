// A play carries its player's promoter ref (PRD §3.15).
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { plays, rounds, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { startRound } from './plays.server'

const db = createDb(databaseUrl())
afterAll(async () => {
  await db.execute(sql`truncate guesses, reports, plays, rounds restart identity cascade`)
  await db.delete(settings)
  await db.$client.end()
})

const now = new Date('2026-03-10T12:00:00Z')

beforeEach(async () => {
  await db.execute(sql`truncate guesses, reports, plays, rounds restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  const json = { round1Date: '2026-01-01', preview: false }
  await db
    .insert(settings)
    .values({ id: 1, json })
    .onConflictDoUpdate({ target: settings.id, set: { json } })
  await db
    .insert(rounds)
    .values({ date: '2026-03-10', number: 1, entryIds: [1, 2, 3, 4, 5], source: 'auto' })
})

async function playAs(account: string | null, cookie: string | null) {
  await db.insert(user).values({ id: 'ann', name: 'ann', email: 'ann@example.com', ref: account })
  await startRound(
    db,
    { userId: 'ann', now, ipCountry: null, ref: cookie },
    { mode: 'daily', date: '2026-03-10' },
  )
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

  it('is none without either', async () => {
    expect(await playAs(null, null)).toBeNull()
  })
})
