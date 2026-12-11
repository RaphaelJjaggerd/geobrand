import { readFileSync } from 'node:fs'

import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { categories, entries, settings } from '~/features/play/schema'
import { createDb } from '~/shared/db/client'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

import { seedDatabase, type SeedEntry } from '../scripts/seed-database.ts'

const db = createDb(databaseUrl())
const geo = loadGeo()
const file = JSON.parse(readFileSync('data/entries.json', 'utf8')) as SeedEntry[]
const now = new Date('2026-03-01T23:30:00Z')

const clean = () =>
  db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )
const rows = () => db.select().from(entries).orderBy(entries.id)
const named = async (name: string) => (await rows()).find((row) => row.name === name)!

beforeEach(async () => {
  await clean()
})
afterAll(async () => {
  await clean()
  await db.$client.end()
})

describe('seed', () => {
  it('loads 1,326 entries, and a second run changes nothing', async () => {
    const first = await seedDatabase(db, file, geo, now)
    const seeded = await rows()
    expect(first.inserted).toBe(1326)
    expect(seeded).toHaveLength(1326)

    const second = await seedDatabase(db, file, geo, new Date('2026-04-01T00:00:00Z'))
    expect(second.inserted).toBe(0)
    expect(await rows()).toEqual(seeded)
    expect(await db.select().from(categories)).toHaveLength(14)
    expect(await db.select().from(settings)).toEqual([
      { id: 1, json: { round1Date: '2026-02-28' } },
    ])
  })

  it('maps the file fields and holds the category slug', async () => {
    await seedDatabase(db, file, geo, now)
    expect(await named('Ferrari')).toMatchObject({
      kind: 'brand',
      label: 'Sports cars',
      category: 'cars-and-transport',
      status: 'live',
      checkedAt: '2026-03-01',
      originCity: null,
      originRegion: null,
    })
    const athletes = (await rows()).filter((row) => row.kind === 'athlete')
    expect(athletes).toHaveLength(746)
  })

  it('puts Atlanta in Georgia and Porto in Porto', async () => {
    await seedDatabase(db, file, geo, now)
    const atlanta = (await rows()).filter((row) => row.city === 'Atlanta')
    expect(new Set(atlanta.map((row) => row.region))).toEqual(new Set(['Georgia']))
    // Super Bock, the Porto fixture of PRD S2, is based in Matosinhos
    expect(await named('Super Bock')).toMatchObject({ country: 'Portugal', region: 'Porto' })
  })

  it('puts in review exactly the entries whose base or origin the map refuses', async () => {
    const result = await seedDatabase(db, file, geo, now)
    const refused = file.filter(
      (e) =>
        geo.hit(e.lat, e.lon)?.c !== e.country ||
        (e.originCountry !== undefined &&
          geo.hit(e.originLat!, e.originLon!)?.c !== e.originCountry),
    )
    const inReview = (await rows()).filter((row) => row.status === 'review')
    expect(inReview.map((row) => row.name)).toEqual(refused.map((e) => e.name))
    expect([...new Set(result.refused.map((r) => r.name))]).toEqual(refused.map((e) => e.name))
  })

  it('refuses a sea pin and a wrong country, with an empty region for that place only', async () => {
    const good = file.find((e) => e.name === 'Alfa Romeo')!
    const result = await seedDatabase(
      db,
      [
        { ...good, name: 'At sea', lat: 0, lon: -30 },
        { ...good, name: 'Wrong origin', originCountry: 'France' },
        { ...good, name: 'Stale region', region: 'Nowhere' },
      ],
      geo,
      now,
    )
    expect(await named('At sea')).toMatchObject({
      status: 'review',
      region: '',
      originRegion: 'Milan',
    })
    expect(await named('Wrong origin')).toMatchObject({
      status: 'review',
      region: 'Turin',
      originRegion: '',
    })
    expect(await named('Stale region')).toMatchObject({ status: 'live', region: 'Turin' })
    expect(result.refused.map((r) => [r.name, r.place, r.found])).toEqual([
      ['At sea', 'base', null],
      ['Wrong origin', 'origin', 'Italy'],
    ])
    expect(result.regionChanges).toEqual([
      { name: 'Stale region', place: 'base', from: 'Nowhere', to: 'Turin' },
    ])
  })
})
