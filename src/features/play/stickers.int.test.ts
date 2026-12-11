import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { databaseUrl } from '~/shared/db/url'

import { fillRounds } from './rounds'
import { categories, entries, rounds, settings } from './schema'
import { homeStickers } from './stickers.server'

// far from UTC, so a local-date slip shows on any host
process.env.TZ = 'Pacific/Auckland'

const db = createDb(databaseUrl())
// late in the UTC day: already the next day in Auckland
const now = new Date('2026-03-10T23:30:00Z')

const clean = () =>
  db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, home_sticker_sets, entries, categories, settings restart identity`,
  )

// 300 entries by default, so that after 16 rounds of 5 there are more than a full set of easy ones left
async function content(sizes = { 1: 120, 2: 120, 3: 60 }) {
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const tiers = [
    ...Array<1>(sizes[1]).fill(1),
    ...Array<2>(sizes[2]).fill(2),
    ...Array<3>(sizes[3]).fill(3),
  ]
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
    const first = await homeStickers(db, { now })
    // two of today's own stickers, so the filters are tested where they matter
    const [one, two] = first.map((sticker) => sticker.name)
    await db.execute(sql`update entries set status = 'hidden' where name = ${one}`)
    await db.execute(sql`update entries set status = 'review' where name = ${two}`)

    // already stored: they leave it when they are read
    const stored = (await homeStickers(db, { now })).map((sticker) => sticker.name)
    expect(stored).not.toContain(one)
    expect(stored).not.toContain(two)
    expect(stored).toHaveLength(58)

    // made again, they are not picked
    await db.execute(sql`truncate home_sticker_sets`)
    const set = await homeStickers(db, { now })
    const hard = await db
      .execute(sql`select name from entries where tier = 3`)
      .then((r) => new Set(r.map((e) => e.name)))

    expect(set).toHaveLength(60)
    for (const sticker of set) {
      expect(Object.keys(sticker).sort()).toEqual(['lat', 'lon', 'name'])
      expect(hard.has(sticker.name)).toBe(false)
    }
    expect(set.map((sticker) => sticker.name)).not.toContain(one)
    expect(set.map((sticker) => sticker.name)).not.toContain(two)
  })

  it('keeps the day’s set when a round is made later, and the round takes none of it', async () => {
    // few enough easy entries that, once the rounds are made, the set is all that is left unused
    await content({ 1: 40, 2: 40, 3: 20 })
    const before = new Date('2026-03-09T12:00:00Z')
    await fillRounds(db, before, () => 0) // rounds from the 8th to the 23rd
    const morning = new Date('2026-03-10T02:00:00Z')

    const first = await homeStickers(db, { now: morning })
    expect(first.length).toBeGreaterThan(0)
    await fillRounds(db, new Date('2026-03-10T03:00:00Z'), () => 0) // the nightly job: the 24th

    const second = await homeStickers(db, { now: new Date('2026-03-10T20:00:00Z') })
    expect(second).toEqual(first)

    const made = await db.select().from(rounds)
    const late = made.find((round) => round.date === '2026-03-24')!
    const picked = new Set(await named(late.entryIds))
    expect(first.filter((sticker) => picked.has(sticker.name))).toEqual([])
  })

  it('is empty when there is nothing to show', async () => {
    expect(await homeStickers(db, { now })).toEqual([])
  })
})
