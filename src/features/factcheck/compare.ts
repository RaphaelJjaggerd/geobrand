// The pure part of the factcheck: what Wikidata says about a candidate, and where our
// entry disagrees. Copied from `made-in-data/factcheck.mjs` (fixes F2 and F5 of the vet).
import type { Finding } from './schema.ts'

export const MATCH_KM = 50

export type Place = {
  prop: string
  name?: string
  lat: number | null
  lon: number | null
  iso: string
}
export type Item = {
  id: string
  human: boolean
  years: Set<number>
  places: Place[]
  websites: string[]
}

export type Checked = {
  kind: 'brand' | 'athlete'
  year: number
  city: string
  lat: number
  lon: number
  country: string
  originCity?: string | null
  originLat?: number | null
  originLon?: number | null
  originCountry?: string | null
}

export function km(a: number, b: number, c: number, d: number) {
  const R = 6371
  const p = Math.PI / 180
  const x = Math.sin(((c - a) * p) / 2)
  const y = Math.sin(((d - b) * p) / 2)
  return 2 * R * Math.asin(Math.sqrt(x * x + Math.cos(a * p) * Math.cos(c * p) * y * y))
}

// names the platform's region names do not give
const ALIASES: Record<string, string> = {
  'Hong Kong': 'HK',
  Turkey: 'TR',
  Myanmar: 'MM',
  'Ivory Coast': 'CI',
  'Trinidad and Tobago': 'TT',
  'Antigua and Barbuda': 'AG',
  'Saint Lucia': 'LC',
  'Bosnia and Herzegovina': 'BA',
}

// retired codes that ICU still names: they share a name with the current code
const RETIRED = new Set([
  'AN',
  'BU',
  'CS',
  'DD',
  'DY',
  'FX',
  'HV',
  'NH',
  'RH',
  'SU',
  'TP',
  'UK',
  'VD',
  'YD',
  'YU',
  'ZR',
])

let byName: Map<string, string> | undefined
/** The ISO two-letter code for a country name, or undefined when it is not known. */
export function isoOf(country: string | null | undefined) {
  if (!country) return undefined
  if (!byName) {
    byName = new Map(Object.entries(ALIASES))
    const names = new Intl.DisplayNames(['en'], { type: 'region' })
    for (let a = 65; a < 91; a++)
      for (let b = 65; b < 91; b++) {
        const code = String.fromCharCode(a, b)
        if (RETIRED.has(code)) continue
        const name = names.of(code)
        if (name && name !== code && !byName.has(name)) byName.set(name, code)
      }
  }
  return byName.get(country)
}

/** The SPARQL rows of one query, grouped by Wikidata item. */
export function parseFacts(
  rows: Array<Record<string, { value: string } | undefined>>,
): Record<string, Item> {
  const by: Record<string, Item> = {}
  for (const r of rows) {
    if (!r.item) continue
    const id = r.item.value.split('/').pop()!
    const e = (by[id] ||= { id, human: false, years: new Set(), places: [], websites: [] })
    e.human = r.human?.value === 'true'
    if (r.date) {
      // an "unknown value" date comes back as a URL: no year then (F5)
      const year = +r.date.value.slice(0, r.date.value.startsWith('-') ? 5 : 4)
      if (Number.isFinite(year)) e.years.add(year)
    }
    if (r.site && !e.websites.includes(r.site.value)) e.websites.push(r.site.value)
    if (r.place && r.prop) {
      const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(r.coord?.value || '')
      const prop = r.prop.value.split('/').pop()!
      const place: Place = {
        prop,
        name: r.placeLabel?.value,
        lat: m ? +m[2]! : null,
        lon: m ? +m[1]! : null,
        iso: r.iso?.value || '',
      }
      // the same place comes back once per website row
      if (!e.places.some((p) => p.prop === prop && p.name === place.name && p.lat === place.lat))
        e.places.push(place)
    }
  }
  return by
}

/** The candidate that is the right kind of thing and has the most of the facts we need. */
export function pick(by: Record<string, Item>, ids: string[], person: boolean) {
  const ok = ids.map((i) => by[i]).filter((e): e is Item => !!e && e.human === person)
  ok.sort(
    (a, b) =>
      b.places.length + b.years.size - (a.places.length + a.years.size) ||
      ids.indexOf(a.id) - ids.indexOf(b.id),
  )
  const best = ok[0]
  return best && best.places.length + best.years.size > 0 ? best : null
}

/** Where the entry disagrees with the matched Wikidata item. `null` item: nothing matched. */
export function compare(e: Checked, w: Item | null): Finding[] {
  const person = e.kind === 'athlete'
  if (!w) return [{ check: 'not found', ours: '', wikidata: 'no matching Wikidata item' }]
  const out: Finding[] = []
  if (w.years.size && ![...w.years].some((y) => Math.abs(y - e.year) <= 1))
    out.push({
      check: person ? 'birth year' : 'founding year',
      ours: String(e.year),
      wikidata: [...w.years].join(' / '),
    })
  const ours = [
    {
      what: person ? 'birthplace' : 'city',
      city: e.city,
      lat: e.lat,
      lon: e.lon,
      country: e.country,
    },
  ]
  if (e.originCity && e.originLat != null && e.originLon != null)
    ours.push({
      what: 'founding city',
      city: e.originCity,
      lat: e.originLat,
      lon: e.originLon,
      country: e.originCountry ?? '',
    })
  const places = w.places.filter((p) => p.lat !== null && p.lon !== null)
  for (const o of ours) {
    if (!places.length) {
      out.push({
        check: o.what,
        ours: o.city,
        wikidata: `Wikidata has no ${person ? 'place of birth' : 'HQ or founding place'}`,
      })
      continue
    }
    const best = places
      .map((p) => ({ p, d: km(o.lat, o.lon, p.lat!, p.lon!) }))
      .sort((a, b) => a.d - b.d)[0]!
    const label = (p: Place) => `${p.name} (${p.prop}${p.iso ? ', ' + p.iso : ''})`
    if (best.d > MATCH_KM)
      out.push({
        check: o.what,
        ours: `${o.city}, ${o.country}`,
        wikidata: places.map(label).join(' / '),
        kmOff: Math.round(best.d),
      })
    else {
      // a country we cannot name is not compared (F2)
      const iso = isoOf(o.country)
      if (best.p.iso && iso && best.p.iso !== iso)
        out.push({
          check: `${o.what} country`,
          ours: o.country,
          wikidata: `${best.p.name}, ${best.p.iso}`,
          kmOff: Math.round(best.d),
        })
    }
  }
  return out
}

/** `https://www.example.com/en/` becomes `example.com`; anything that is not a web address is undefined. */
export function domainOf(site: string) {
  try {
    const url = new URL(site)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return url.hostname.replace(/^www\./, '').toLowerCase() || undefined
  } catch {
    return undefined
  }
}
