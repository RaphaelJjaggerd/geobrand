import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { databaseUrl } from '~/shared/db/url'

import { fillRounds } from './rounds'
import { categories, entries, rounds, settings } from './schema'
import { homeStickers } from './stickers.server'

const db = createDb(databaseUrl())
// late in the UTC day, so a local-time slip would show
const now = new Date('2026-03-10T23:30:00Z')

const clean = () =>
  db.execute(
    sql`truncate guesses, reports, plays, rounds, entries, categories, settings restart identity`,
  )

// 300 entries, so that after 16 rounds of 5 there are more than a full set of easy ones left
async function content() {
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const tiers = [...Array<1>(120).fill(1), ...Array<2>(120).fill(2), ...Array<3>(60).fill(3)]
  await db.insert(entries).values(
    tiers.map((tier, i) => ({
      name: `Entry ${i}`,
      initials: 'E',
      kind: 'brand' as const,
      label: 'Cars',
      category: 'cars',
      tier,
      year: 1900,
      city: 'Turin',
      lat: 45,
      lon: 7.7,
      country: 'Italy',
      region: 'Turin',
    })),
  )
}

const named = (ids: number[]) =>
  db.execute(sql`select name from entries where id in ${ids}`).then((r) => r.map((e) => e.name))

beforeEach(async () => {
  await clean()
})
afterAll(async () => {
  await clean()
  await db.$client.end()
})

describe('home stickers', () => {
  it('holds none of yesterday’s round or any round already made', async () => {
    await content()
    await fillRounds(db, now, () => 0)
    const made = await db.select().from(rounds)
    const spoiled = new Set(await named(made.flatMap((round) => round.entryIds)))
    expect(made.map((round) => round.date)).toContain('2026-03-09') // yesterday's round exists

    const set = await homeStickers(db, { now })

    expect(set).toHaveLength(60)
    expect(set.filter((sticker) => spoiled.has(sticker.name))).toEqual([])
    expect(new Set(set.map((sticker) => sticker.name)).size).toBe(60)
  })

  it('gives two callers on one UTC day the same set, and the next day another', async () => {
    await content()
    await fillRounds(db, now, () => 0)

    const first = await homeStickers(db, { now })
    const second = await homeStickers(db, { now: new Date('2026-03-10T00:00:01Z') })
    const later = await homeStickers(db, { now: new Date('2026-03-11T08:00:00Z') })

    expect(second).toEqual(first)
    expect(later.map((sticker) => sticker.name)).not.toEqual(first.map((sticker) => sticker.name))
  })

  it('sends name and position only, for live easy entries only', async () => {
    await content()
    await db.execute(sql`update entries set status = 'hidden' where name = 'Entry 0'`)
    await db.execute(sql`update entries set status = 'review' where name = 'Entry 1'`)

    const set = await homeStickers(db, { now })
    const names = await db
      .execute(sql`select name from entries where tier = 3`)
      .then((r) => new Set(r.map((e) => e.name)))

    for (const sticker of set) {
      expect(Object.keys(sticker).sort()).toEqual(['lat', 'lon', 'name'])
      expect(names.has(sticker.name)).toBe(false)
    }
    expect(set.map((sticker) => sticker.name)).not.toContain('Entry 0')
    expect(set.map((sticker) => sticker.name)).not.toContain('Entry 1')
  })

  it('is empty when there is nothing to show', async () => {
    expect(await homeStickers(db, { now })).toEqual([])
  })
})
