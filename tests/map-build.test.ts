import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { feature } from 'topojson-client'

import { buildMap, geomPath, outline, readBorders, splitMap } from '../scripts/map.ts'
import { MAP_FILE, REGIONS_FILE } from '../src/shared/geo/engine/map-file.ts'

const ringArea = (ring: number[][]) => {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    a += ring[j]![0]! * ring[i]![1]! - ring[i]![0]! * ring[j]![1]!
  return Math.abs(a / 2)
}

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
    // the first ring is the borders file's biggest New York polygon, not Natural Earth's own
    const polygon = (coordinates: number[][][]): GeoJSON.Polygon => ({
      type: 'Polygon',
      coordinates,
    })
    const areaOf = (p: number[][][]) => ringArea(p[0]!)
    const biggest = (polys: number[][][][]) =>
      polys.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a))
    const nyShape = borders.objects.layer.geometries.find(
      (g) => g.properties!.adm0_a3 === 'USA' && g.properties!.name === 'New York',
    )!
    const bordersMainland = biggest(
      (feature(borders, nyShape) as GeoJSON.Feature<GeoJSON.MultiPolygon>).geometry.coordinates,
    )
    const mainlandPath = geomPath(polygon(bordersMainland))
    expect(region[3].startsWith(mainlandPath)).toBe(true)
    expect(region[3].startsWith(geomPath(polygon(biggest(ny))))).toBe(false)
    // the outline carries the same islands, so a coast is drawn once
    const rings = outline(borders, 'USA').coordinates.map((p) => JSON.stringify(p[0]))
    const islands = ny.filter((p: number[][][]) => p !== biggest(ny)) // all but the mainland
    for (const island of islands) expect(rings).toContain(JSON.stringify(island[0]))
  })

  it('is committed as two files under public/map, each with its content hash in the name', () => {
    const { outlines, regions } = splitMap(map)
    const hashOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 8)
    const first = readFileSync(`public/map/${MAP_FILE}`, 'utf8')
    const second = readFileSync(`public/map/${REGIONS_FILE}`, 'utf8')
    expect(MAP_FILE).toBe(`map.${hashOf(first)}.json`)
    expect(REGIONS_FILE).toBe(`regions.${hashOf(second)}.json`)
    expect(readdirSync('public/map').sort()).toEqual([MAP_FILE, REGIONS_FILE])
    // rebuilt after any change to the input or the build
    expect(first).toBe(JSON.stringify(outlines))
    expect(second).toBe(JSON.stringify(regions))
  })

  it('keeps the regions out of the first file, so a first draw parses the outlines only', () => {
    const first = JSON.parse(readFileSync(`public/map/${MAP_FILE}`, 'utf8')) as typeof map
    expect(first.R).toEqual([])
    expect(first.O).toHaveLength(map.O.length)
    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(250_000)
  })
})
