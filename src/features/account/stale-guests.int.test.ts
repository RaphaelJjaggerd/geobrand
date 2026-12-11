import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { categories, entries, guesses, plays, reports, session, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { deleteStaleGuests } from './stale-guests.server'

const db = createDb(databaseUrl())

const now = new Date('2026-06-10T03:00:00Z')
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000)

const clean = async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

beforeEach(clean)
afterAll(async () => {
  await clean()
  await db.$client.end()
})

async function person(
  id: string,
  createdDaysAgo: number,
  playedDaysAgo: number[] = [],
  guest = true,
) {
  await db.insert(user).values({
    id,
    name: id,
    email: `${id}@stale.invalid`,
    isAnonymous: guest,
    createdAt: daysAgo(createdDaysAgo),
  })
  for (const days of playedDaysAgo)
    await db.insert(plays).values({
      userId: id,
      mode: 'practice',
      startedAt: daysAgo(days),
      clientDate: daysAgo(days).toISOString().slice(0, 10),
    })
}

const left = async () => (await db.select().from(user)).map((u) => u.id).sort()

describe('deleteStaleGuests', () => {
  it('deletes a guest whose last play is 91 days old', async () => {
    await person('gone', 200, [150, 91])

    await deleteStaleGuests(db, now)

    expect(await left()).toEqual([])
  })

  it('deletes a guest who never played and was created 91 days ago', async () => {
    await person('gone', 91)

    await deleteStaleGuests(db, now)

    expect(await left()).toEqual([])
  })

  it('keeps a guest who played 10 days ago, however old', async () => {
    await person('kept', 200, [150, 10])

    await deleteStaleGuests(db, now)

    expect(await left()).toEqual(['kept'])
  })

  it('keeps a guest until more than 90 days have passed', async () => {
    await person('played', 200, [90])
    await person('never', 90)

    await deleteStaleGuests(db, now)

    expect(await left()).toEqual(['never', 'played'])
  })

  it('keeps an account, however long ago it played', async () => {
    await person('account', 200, [150], false)

    await deleteStaleGuests(db, now)

    expect(await left()).toEqual(['account'])
  })

  it('keeps the plays and guesses without their user, and deletes the reports and sessions', async () => {
    await person('gone', 200, [91])
    await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
    const [entry] = await db
      .insert(entries)
      .values({
        name: 'Fiat',
        initials: 'Fi',
        kind: 'brand',
        label: 'Cars',
        category: 'cars',
        tier: 1,
        year: 1899,
        city: 'Turin',
        lat: 45.07,
        lon: 7.69,
        country: 'Italy',
        region: 'Turin',
      })
      .returning()
    const [play] = await db.select().from(plays).where(eq(plays.userId, 'gone'))
    await db.insert(guesses).values({
      playId: play!.id,
      userId: 'gone',
      entryId: entry!.id,
      idx: 0,
      shownAt: daysAgo(91),
    })
    await db
      .insert(reports)
      .values({ entryId: entry!.id, userId: 'gone', reason: 'other', clientDate: '2026-03-11' })
    await db
      .insert(session)
      .values({ id: 's', token: 's', userId: 'gone', expiresAt: now, updatedAt: now })

    await deleteStaleGuests(db, now)

    expect(await db.select().from(plays)).toMatchObject([{ id: play!.id, userId: null }])
    expect(await db.select().from(guesses)).toMatchObject([{ userId: null }])
    expect(await db.select().from(reports)).toEqual([])
    expect(await db.select().from(session)).toEqual([])
  })
})
