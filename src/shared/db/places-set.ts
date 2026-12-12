// The places to pick from (PRD §3.4): countries, regions and cities from the live entries. Places
// practice and places rooms both draw their round from it.
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { buildPlaces } from '~/core/places'
import type { Geo } from '~/shared/geo/engine/geo'

import { entries } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>

/** Countries, regions and cities to pick from. It holds places, never an entry's name. */
export async function placesSet(db: Db, { map }: { map: Geo }) {
  const live = await db
    .select({
      city: entries.city,
      lat: entries.lat,
      lon: entries.lon,
      country: entries.country,
      region: entries.region,
      originCity: entries.originCity,
      originLat: entries.originLat,
      originLon: entries.originLon,
      originCountry: entries.originCountry,
      originRegion: entries.originRegion,
    })
    .from(entries)
    .where(eq(entries.status, 'live'))
  return buildPlaces(live, map)
}
