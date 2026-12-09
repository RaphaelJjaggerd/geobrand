// The first import of data/entries.json (PRD §3.3). It fills an empty `entries`
// table only, so a re-run never undoes what the owner has changed since.
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { checkLocation } from '../src/core/location.ts'
import { categories, entries, settings } from '../src/features/play/schema.ts'
import type { Geo } from '../src/shared/geo/engine/geo.ts'

/** One record of data/entries.json: `kind` there is the descriptor. */
export type SeedEntry = {
  name: string
  initials: string
  kind: string
  category: string
  tier: number
  year: number
  isPerson: boolean
  city: string
  lat: number
  lon: number
  country: string
  region: string
  originCity?: string
  originLat?: number
  originLon?: number
  originCountry?: string
  originRegion?: string
}

type Place = 'base' | 'origin'
export type Refusal = {
  name: string
  place: Place
  city: string
  country: string
  found: string | null
}
export type RegionChange = { name: string; place: Place; from: string; to: string }

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const isoDay = (time: Date) => time.toISOString().slice(0, 10)

export async function seedDatabase(
  db: PostgresJsDatabase<Record<string, unknown>>,
  file: SeedEntry[],
  geo: Pick<Geo, 'hit'>,
  now: Date,
) {
  const refused: Refusal[] = []
  const regionChanges: RegionChange[] = []

  // the region to store, or '' for a refused place
  function region(
    name: string,
    place: Place,
    city: string,
    lat: number,
    lon: number,
    country: string,
    given: string,
  ) {
    const check = checkLocation(geo, lat, lon, country)
    if (!check.ok) {
      refused.push({ name, place, city, country, found: check.found })
      return ''
    }
    if (check.region !== given) regionChanges.push({ name, place, from: given, to: check.region })
    return check.region
  }

  const names = [...new Set(file.map((e) => e.category))].sort()
  const today = isoDay(now)

  const values = file.map((e) => {
    const before = refused.length
    const base = region(e.name, 'base', e.city, e.lat, e.lon, e.country, e.region)
    const origin =
      e.originCity === undefined
        ? null
        : region(
            e.name,
            'origin',
            e.originCity,
            e.originLat!,
            e.originLon!,
            e.originCountry!,
            e.originRegion!,
          )
    return {
      name: e.name,
      initials: e.initials,
      kind: e.isPerson ? ('athlete' as const) : ('brand' as const),
      label: e.kind,
      category: slugOf(e.category),
      tier: e.tier as 1 | 2 | 3,
      year: e.year,
      city: e.city,
      lat: e.lat,
      lon: e.lon,
      country: e.country,
      region: base,
      originCity: e.originCity ?? null,
      originLat: e.originLat ?? null,
      originLon: e.originLon ?? null,
      originCountry: e.originCountry ?? null,
      originRegion: origin,
      status: refused.length > before ? ('review' as const) : ('live' as const),
      checkedAt: today,
    }
  })

  const inserted = await db.transaction(async (tx) => {
    // round 1 is the day before seeding (PRD §3.10)
    await tx
      .insert(settings)
      .values({ id: 1, json: { round1Date: isoDay(new Date(now.getTime() - 86_400_000)) } })
      .onConflictDoNothing()
    const existing = await tx.select({ id: entries.id }).from(entries).limit(1)
    if (existing.length) return 0
    await tx
      .insert(categories)
      .values(names.map((name, i) => ({ name, slug: slugOf(name), sortOrder: i })))
      .onConflictDoNothing()
    await tx.insert(entries).values(values)
    return values.length
  })

  return { inserted, refused, regionChanges }
}
