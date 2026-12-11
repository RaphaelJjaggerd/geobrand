// Places practice (PRD §3.4): 1 country, 2 regions, 2 cities, each its own answer. The browser
// and the rooms service run this same code, so nothing here reads a database or the DOM.
import type { Geo } from '../shared/geo/engine/geo.ts'
import { initialsOf } from './initials.ts'
import { scoreAnswers, type Answer, type Pin, type Score, type ScoringMap } from './scoring.ts'

export type PlaceKind = 'country' | 'region' | 'city'
/** A place's answer: `whole` says a pin anywhere inside the country or region counts. */
export type PlaceAnswer = Answer & { whole?: 'country' | 'region' }
export type Place = {
  kind: PlaceKind
  name: string
  initials: string
  /** more than one when a region's name is used in two countries */
  answers: PlaceAnswer[]
}

/** The fields of an `entries` row that the cities and the region test read. */
export type PlaceEntry = {
  city: string
  lat: number
  lon: number
  country: string
  region: string
  originCity: string | null
  originLat: number | null
  originLon: number | null
  originCountry: string | null
  originRegion: string | null
}

/** Regions only come from countries with plenty of entries, so they are fair. */
export const REGION_MIN_ENTRIES = 12
/** How many of each kind a round has, in order. */
export const PLACES_MIX: readonly [PlaceKind, number][] = [
  ['country', 1],
  ['region', 2],
  ['city', 2],
]

export function buildPlaces(
  entries: PlaceEntry[],
  geo: Pick<Geo, 'NAMES' | 'COUNTRY' | 'FR' | 'toGeo'>,
): Place[] {
  const out: Place[] = []
  const count = new Map<string, number>()
  for (const e of entries) count.set(e.country, (count.get(e.country) ?? 0) + 1)

  for (const name of geo.NAMES) {
    const k = geo.COUNTRY[name]!
    const [lat, lon] = geo.toGeo(k.mx, k.my)
    out.push({
      kind: 'country',
      name,
      initials: initialsOf(name),
      answers: [{ lat, lon, c: name, r: '', city: '', whole: 'country' }],
    })
  }

  const regions = new Map<string, Place>()
  for (const f of geo.FR) {
    if (!f.r || f.r === f.c || (count.get(f.c) ?? 0) < REGION_MIN_ENTRIES) continue
    const [lat, lon] = geo.toGeo(f.mx, f.my)
    const answer: PlaceAnswer = { lat, lon, c: f.c, r: f.r, city: '', whole: 'region' }
    let place = regions.get(f.r)
    if (!place) {
      place = { kind: 'region', name: f.r, initials: initialsOf(f.r), answers: [] }
      regions.set(f.r, place)
      out.push(place)
    }
    // a name used in two countries takes a pin in either
    if (!place.answers.some((a) => a.c === f.c)) place.answers.push(answer)
  }

  const seen = new Set<string>()
  for (const e of entries) {
    const spots = [
      { city: e.city, lat: e.lat, lon: e.lon, c: e.country, r: e.region },
      {
        city: e.originCity,
        lat: e.originLat,
        lon: e.originLon,
        c: e.originCountry,
        r: e.originRegion,
      },
    ]
    for (const s of spots) {
      if (!s.city || s.lat === null || s.lon === null || s.c === null) continue
      const key = `${s.city}|${s.c}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        kind: 'city',
        name: s.city,
        initials: initialsOf(s.city),
        answers: [{ lat: s.lat, lon: s.lon, c: s.c, r: s.r ?? '', city: s.city }],
      })
    }
  }
  return out
}

/**
 * One round: 1 country, 2 regions, 2 cities, none twice. A kind with too few places gives
 * what it has, so the round may be short, but never holds an `undefined`.
 */
export function pickPlaces(places: Place[], random: () => number): Place[] {
  const out: Place[] = []
  for (const [kind, n] of PLACES_MIX) {
    const pool = places.filter((p) => p.kind === kind)
    for (let i = 0; i < n && pool.length; i++)
      out.push(pool.splice(Math.floor(random() * pool.length), 1)[0]!)
  }
  return out
}

/** Score a pin against a place. No hint on a country (PRD §3.4): `hinted` is ignored there. */
export const scorePlace = (
  place: Place,
  pin: Pin | null,
  hinted: boolean,
  map: ScoringMap,
): Score => scoreAnswers(place.answers, pin, hinted && place.kind !== 'country', map)

/** The sum of a round's points, which the browser reports to `finishPlaces`. */
export const placesTotal = (points: number[]) => points.reduce((sum, p) => sum + p, 0)
