import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { buildMap, outline, readBorders } from '../scripts/map.ts'
import { MAP_FILE } from '../src/shared/geo/engine/map-file.ts'

const borders = readBorders()
const shapes = borders.objects.layer.geometries.map((g) => g.properties!)
const map = buildMap(borders)

// The map's country names, where they differ from the borders file's.
const RENAMED: Record<string, string> = {
  'United States of America': 'United States',
  'United Republic of Tanzania': 'Tanzania',
  'Republic of Serbia': 'Serbia',
  'Republic of the Congo': 'Congo',
  'Democratic Republic of the Congo': 'DR Congo',
  'Hong Kong S.A.R.': 'Hong Kong',
  'The Bahamas': 'Bahamas',
  'Czech Republic': 'Czechia',
}

// Too small to survive packing at 0.01 degrees.
const TOO_SMALL = ['Vatican|Vatican', 'Malta|Mdina', 'Malta|Fontana']

const tally = (names: string[]) => {
  const counts: Record<string, number> = {}
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1
  return counts
}

describe('map build', () => {
  it('puts the regions of every country in the borders file in the map', () => {
    const expected = tally(shapes.map((p) => RENAMED[p.admin] ?? p.admin))
    for (const dropped of TOO_SMALL) {
      const country = dropped.split('|')[0]!
      expected[country]! -= 1
      if (!expected[country]) delete expected[country]
    }
    expect(tally(map.R.map((r) => r[0]))).toEqual(expected)
    expect(map.R.every((r) => r[1] && r[3])).toBe(true)
    expect(map.C).toEqual([])
  })

  it('keeps the region names the entries use', () => {
    const drawn = new Set(map.R.map((r) => `${r[0]}|${r[1]}`))
    const entries = JSON.parse(
      readFileSync('docs/reference/made-in-prototype/data/entries.json', 'utf8'),
    ) as Record<string, string | undefined>[]
    const wanted = entries.flatMap((e) => [
      `${e.country}|${e.region}`,
      ...(e.originCountry ? [`${e.originCountry}|${e.originRegion}`] : []),
    ])
    expect(wanted.filter((name) => !drawn.has(name))).toEqual([])
  })

  it('draws one outline per country code', () => {
    expect(map.O).toHaveLength(new Set(shapes.map((p) => p.adm0_a3)).size - 1) // Vatican
  })

  it('drops the sliver holes in a merged outline and keeps the real ones', () => {
    const holes = (code: string) => outline(borders, code).coordinates.flatMap((p) => p.slice(1))
    expect(holes('KEN')).toEqual([])
    expect(holes('ZAF').length).toBeGreaterThan(0) // Lesotho
  })

  it("keeps New York's mainland from the borders file and takes only the islands from Natural Earth", () => {
    const ny = JSON.parse(readFileSync('data/new-york.geojson', 'utf8')).geometry.coordinates
    const region = map.R.find((r) => r[0] === 'United States' && r[1] === 'New York')!
    // the borders file's mainland, then the Natural Earth polygons but its own mainland
    expect(region[3].split('M').length - 1).toBe(1 + (ny.length - 1))
    // the outline carries the same islands, so a coast is drawn once
    const rings = outline(borders, 'USA').coordinates.map((p) => JSON.stringify(p[0]))
    const islands = ny.filter((_: unknown, i: number) => i > 0) // the mainland is the first polygon
    for (const island of islands) expect(rings).toContain(JSON.stringify(island[0]))
  })

  it('is committed under public/map with its content hash in the name', () => {
    const text = readFileSync(`public/map/${MAP_FILE}`, 'utf8')
    const hash = createHash('sha256').update(text).digest('hex').slice(0, 8)
    expect(MAP_FILE).toBe(`map.${hash}.json`)
    expect(readdirSync('public/map')).toEqual([MAP_FILE])
    expect(text).toBe(JSON.stringify(map)) // rebuilt after any change to the input or the build
  })
})
