// Places practice on the server (PRD §3.5): the places to pick from, and a finished round's total.
// The round itself is picked and scored in the browser; the play is started by `startRound`.
import { and, eq, isNull } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { buildPlaces } from '~/core/places'
import { hasPlus } from '~/shared/db/plus'
import type { Geo } from '~/shared/geo/engine/geo'

import { finishPlacesInput } from './inputs'
import { entries, plays } from './schema'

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

/** Whether the player has Plus, which lifts the places round's one free hint (PRD §3.4). */
export const placesPlus = (db: Db, { userId, now }: { userId: string; now: Date }) =>
  hasPlus(db, userId, now)

/** Saves the total the browser counted, once, and ends the play. The total is untrusted. */
export async function finishPlaces(
  db: Db,
  { userId, now }: { userId: string; now: Date },
  input: unknown,
) {
  const { playId, total } = finishPlacesInput.parse(input)
  const done = await db
    .update(plays)
    .set({ total, finishedAt: now })
    .where(
      and(
        eq(plays.id, playId),
        eq(plays.userId, userId),
        eq(plays.mode, 'places'),
        isNull(plays.finishedAt),
      ),
    )
    .returning({ id: plays.id })
  if (!done.length) throw new Error('No unfinished places round')
  return { total }
}
