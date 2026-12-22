// The waitlist screen's figures (PRD §3.15): the place on the list and the score of the one game.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { plays } from './schema'
import { waitlistPlace, waitlistStatus } from './waitlist.server'

const db = createDb(databaseUrl())
const now = new Date('2026-03-10T12:00:00Z')

const clean = async () => {
  await db.execute(sql`truncate plays, settings restart identity cascade`)
  await db.execute(sql`delete from "user"`)
}

beforeEach(clean)
afterAll(async () => {
  await clean()
  await db.$client.end()
})

/** A signed-up account with a verified email, made at `minute` past ten. */
const account = (id: string, minute: number, extra: Partial<typeof user.$inferInsert> = {}) =>
  db.insert(user).values({
    id,
    name: id,
    email: `${id}@example.com`,
    emailVerified: true,
    createdAt: new Date(Date.UTC(2026, 2, 1, 10, minute)),
    ...extra,
  })

const place = (userId: string) => waitlistPlace(db, { userId, now })

describe('the place on the list', () => {
  it('is the order of sign-up', async () => {
    // inserted and named against the order of sign-up
    await account('a', 2)
    await account('b', 1)

    expect(await place('b')).toBe(1)
    expect(await place('a')).toBe(2)
  })

  it('breaks a tie in sign-up time the same way every time', async () => {
    await account('b', 1)
    await account('a', 1)

    expect(await place('a')).toBe(1)
    expect(await place('b')).toBe(2)
  })

  it.each([
    ['a guest', { isAnonymous: true }],
    ['a banned account', { banned: true }],
    ['an admin', { role: 'admin' }],
    ['an unverified email', { emailVerified: false }],
  ])('does not count %s', async (_, extra) => {
    await account('left-out', 1, extra)
    await account('ann', 2)

    expect(await place('ann')).toBe(1)
    expect(await place('left-out')).toBeNull()
  })

  it('counts an account whose ban has run out', async () => {
    await account('was-banned', 1, { banned: true, banExpires: new Date('2026-03-09T00:00:00Z') })
    await account('ann', 2)

    expect(await place('ann')).toBe(2)
  })
})

describe('the score', () => {
  const play = (day: number, total: number, finished: boolean, userId = 'ann') =>
    db.insert(plays).values({
      userId,
      mode: 'daily',
      startedAt: new Date(Date.UTC(2026, 2, day, 9)),
      finishedAt: finished ? new Date(Date.UTC(2026, 2, day, 9, 5)) : null,
      total,
      clientDate: `2026-03-0${day}`,
    })
  const score = async () => (await waitlistStatus(db, { userId: 'ann', now })).score

  beforeEach(() => account('ann', 1))

  it('is that of the first game finished', async () => {
    await play(1, 100, false)
    await play(3, 3000, true)
    await play(2, 2000, true)

    expect(await score()).toBe(2000)
  })

  it('is what was locked in where the game was left unfinished, and nobody else’s', async () => {
    await account('bob', 2)
    await play(1, 4000, true, 'bob')
    await play(2, 700, false)

    expect(await score()).toBe(700)
  })
})
