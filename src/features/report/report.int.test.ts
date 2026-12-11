import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { categories, entries, reports, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { ALREADY_REPORTED, REPORT_LIMIT } from './inputs'
import { reportAnswer } from './report.server'

const db = createDb(databaseUrl())

const start = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const as = (userId: string, now = start) => ({ userId, now })

const clean = async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

let ids: number[]

beforeEach(async () => {
  await clean()
  await db
    .insert(user)
    .values(['ann', 'bob', 'cy'].map((id) => ({ id, name: id, email: `${id}@guest.invalid` })))
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const made = await db
    .insert(entries)
    .values(
      [0, 1, 2].map((i) => ({
        name: `Entry ${i}`,
        initials: `E${i}`,
        kind: 'brand' as const,
        label: 'Cars',
        category: 'cars',
        tier: 1 as const,
        year: 1900 + i,
        city: 'Turin',
        lat: 45.07,
        lon: 7.68,
        country: 'Italy',
        region: 'Turin',
      })),
    )
    .returning()
  ids = made.map((e) => e.id)
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const report = (userId: string, entryId = ids[0]!, extra = {}) =>
  reportAnswer(db, as(userId), { entryId, reason: 'country', date: today, ...extra })
const status = async (entryId = ids[0]!) =>
  (await db.select().from(entries).where(eq(entries.id, entryId)))[0]!.status

describe('reportAnswer', () => {
  it('keeps the reason and the note', async () => {
    await report('ann', ids[0]!, { reason: 'founded', note: '  Born in Genoa  ' })

    expect(await db.select().from(reports)).toMatchObject([
      { entryId: ids[0], userId: 'ann', reason: 'founded', note: 'Born in Genoa', status: 'open' },
    ])
  })

  it('moves the entry to review on the third open report, not the second', async () => {
    await report('ann')
    await report('bob')
    expect(await status()).toBe('live')

    await report('cy')
    expect(await status()).toBe('review')
  })

  it('does not count a report that is no longer open', async () => {
    await report('ann')
    await report('bob')
    await db.update(reports).set({ status: 'rejected' })

    await report('cy')
    expect(await status()).toBe('live')
  })

  it('counts three reports sent at once', async () => {
    await Promise.all(['ann', 'bob', 'cy'].map((id) => report(id)))

    expect(await status()).toBe('review')
  })

  it('refuses a second report on one entry by one user', async () => {
    await report('ann')

    await expect(report('ann', ids[0]!, { reason: 'region' })).rejects.toThrow(ALREADY_REPORTED)
    expect(await db.select().from(reports)).toHaveLength(1)
  })

  it('refuses the report over the daily limit and counts the next local day anew', async () => {
    await db.update(settings).set({ json: { round1Date: '2026-03-01', reportsPerDay: 2 } })
    await report('ann', ids[0]!)
    await report('ann', ids[1]!)

    await expect(report('ann', ids[2]!)).rejects.toThrow(REPORT_LIMIT)
    // another user has their own count
    await report('bob', ids[2]!)
    // the next local day, which exists somewhere at this time
    await reportAnswer(db, as('ann', new Date(start.getTime() + 12 * 3600 * 1000)), {
      entryId: ids[2]!,
      reason: 'country',
      date: '2026-03-11',
    })
    expect(await db.select().from(reports)).toHaveLength(4)
  })

  it('says a report was already sent, not that the limit is reached, at the limit', async () => {
    await db.update(settings).set({ json: { round1Date: '2026-03-01', reportsPerDay: 1 } })
    await report('ann', ids[0]!)

    await expect(report('ann', ids[0]!)).rejects.toThrow(ALREADY_REPORTED)
  })

  it('counts one player’s reports on different entries sent at once against the limit', async () => {
    await db.update(settings).set({ json: { round1Date: '2026-03-01', reportsPerDay: 1 } })

    const sent = await Promise.allSettled(ids.map((id) => report('ann', id)))

    expect(sent.filter((s) => s.status === 'fulfilled')).toHaveLength(1)
    expect(await db.select().from(reports)).toHaveLength(1)
  })

  it('refuses a date that is nowhere today, an unknown entry and a bad reason', async () => {
    await expect(report('ann', ids[0]!, { date: '2026-03-14' })).rejects.toThrow('date')
    await expect(report('ann', 99999)).rejects.toThrow('No such entry')
    await expect(report('ann', ids[0]!, { reason: 'rude' })).rejects.toThrow()
    await expect(report('ann', ids[0]!, { note: 'x'.repeat(301) })).rejects.toThrow()
    expect(await db.select().from(reports)).toHaveLength(0)
  })

  it('goes with the user when the user is deleted', async () => {
    await report('ann')
    await db.delete(user).where(eq(user.id, 'ann'))

    expect(await db.select().from(reports)).toHaveLength(0)
  })
})
