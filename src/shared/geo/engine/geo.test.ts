// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { createGeo } from './geo.ts'
import { loadGeo } from './load-file.ts'
import { MAP_FILE, REGIONS_FILE } from './map-file.ts'
import type { PackedMap, PackedRegions } from './packed-map.ts'

const geo = loadGeo()
const under = (lat: number, lon: number) => {
  const f = geo.hit(lat, lon)
  return f && `${f.c}|${f.r}`
}

type Entry = {
  name: string
  lat: number
  lon: number
  country: string
  originLat?: number
  originLon?: number
  originCountry?: string
}

describe('geo engine', () => {
  it('runs with no DOM', () => {
    expect('document' in globalThis).toBe(false)
    expect('window' in globalThis).toBe(false)
  })

  it('draws from the outlines alone, and gets its regions and country centres when they are added', () => {
    const read = <T>(file: string) => JSON.parse(readFileSync(`public/map/${file}`, 'utf8')) as T
    const early = createGeo(read<PackedMap>(MAP_FILE))
    expect(early.FO.length).toBeGreaterThan(200)
    expect(early.FR).toHaveLength(0)
    expect(early.NAMES).toHaveLength(0)
    early.addRegions(read<PackedRegions>(REGIONS_FILE))
    expect(early.FR).toHaveLength(geo.FR.length)
    expect(early.NAMES.length).toBeGreaterThan(150)
    expect(early.NAMES).toEqual(geo.NAMES)
    expect(early.COUNTRY['Kenya']!.area).toBeGreaterThan(0)
    expect(early.COUNTRY['Kenya']).toEqual(geo.COUNTRY['Kenya'])
    expect(early.hit(33.749, -84.388)?.r).toBe('Georgia')
  })

  it('finds the region under a point', () => {
    expect(under(33.749, -84.388)).toBe('United States|Georgia')
    expect(under(41.1496, -8.6109)).toBe('Portugal|Porto')
  })

  it('snaps a pin 10 km off a coast to land', () => {
    // The Landes coast runs north to south near 1.35 W, so 1.475 W is 10 km out.
    expect(geo.km(44, -1.35, 44, -1.475)).toBeCloseTo(10, 0)
    expect(under(44, -1.475)).toBe('France|Landes')
  })

  it('returns nothing for open ocean', () => {
    expect(geo.hit(30, -40)).toBeNull()
    expect(geo.hit(44, -3)).toBeNull() // 130 km off the same coast
  })

  it('measures great circle distance in km', () => {
    expect(geo.km(48.8566, 2.3522, 51.5074, -0.1278)).toBeCloseTo(344, 0)
  })

  it('projects to flat map units and back', () => {
    const [x, y] = geo.toMap(41.1496, -8.6109)
    const [lat, lon] = geo.toGeo(x, y)
    expect(lat).toBeCloseTo(41.1496, 6)
    expect(lon).toBeCloseTo(-8.6109, 6)
  })

  it('has a finite centre for every country', () => {
    expect(geo.NAMES).toHaveLength(224)
    for (const name of geo.NAMES) {
      const c = geo.COUNTRY[name]!
      expect(Number.isFinite(c.mx) && Number.isFinite(c.my), name).toBe(true)
    }
  })

  it('puts all but six entry places in the prototype data on land in their own country', () => {
    const entries = JSON.parse(
      readFileSync('docs/reference/made-in-prototype/data/entries.json', 'utf8'),
    ) as Entry[]
    expect(entries).toHaveLength(1326)

    const places = entries.flatMap((e) => [
      { name: `${e.name} (base)`, lat: e.lat, lon: e.lon, country: e.country },
      ...(e.originCountry
        ? [
            {
              name: `${e.name} (origin)`,
              lat: e.originLat!,
              lon: e.originLon!,
              country: e.originCountry,
            },
          ]
        : []),
    ])
    const wrong = places.flatMap((p) => {
      const found = geo.hit(p.lat, p.lon)?.c
      return found === p.country ? [] : [`${p.name}: ${p.country} -> ${found ?? 'no land'}`]
    })
    const lacking = places.filter((p) => !geo.COUNTRY[p.country]).map((p) => p.country)

    expect(lacking).toEqual([])
    // Border places on simplified outlines. The seed (2.1) marks these `review`.
    expect(wrong).toEqual([
      'illy (base): Italy -> Slovenia',
      'Generali (base): Italy -> Slovenia',
      'Mobileye (base): Israel -> West Bank',
      'SpaceX (base): United States -> Mexico',
      'Circle K (origin): United States -> Mexico',
      'Darwin Núñez (base): Uruguay -> Brazil',
    ])
    expect(places).toHaveLength(1422)
  })

  it('puts New York City in New York, not New Jersey', () => {
    expect(under(40.71427, -74.00597)).toBe('United States|New York')
    const entries = JSON.parse(
      readFileSync('docs/reference/made-in-prototype/data/entries.json', 'utf8'),
    ) as (Entry & { region?: string; originRegion?: string })[]
    const places = entries.flatMap((e) => [
      ...(e.country === 'United States' && e.region === 'New York'
        ? [{ name: e.name, lat: e.lat, lon: e.lon }]
        : []),
      ...(e.originCountry === 'United States' && e.originRegion === 'New York'
        ? [{ name: e.name + ' (origin)', lat: e.originLat!, lon: e.originLon! }]
        : []),
    ])
    expect(places).toHaveLength(22)
    expect(places.filter((p) => under(p.lat, p.lon) !== 'United States|New York')).toEqual([])
  })
})
