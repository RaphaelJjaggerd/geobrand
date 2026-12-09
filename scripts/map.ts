// Packs data/borders.topojson, with New York's shape from data/new-york.geojson,
// into the map the geo engine reads. The projection, path packing and name fixes
// are from the prototype's build-map.js.
import { readFileSync } from 'node:fs'
import { feature, merge } from 'topojson-client'
import type { MultiPolygon, Polygon, Topology } from 'topojson-specification'

import type { PackedMap } from '../src/shared/geo/engine/packed-map.ts'

type Shape = { admin: string; adm0_a3: string; name: string; name_en?: string; type_en?: string }
type Area = Polygon<Shape> | MultiPolygon<Shape>
export type Borders = Topology<{ layer: { type: 'GeometryCollection'; geometries: Area[] } }>

export const readBorders = (): Borders =>
  JSON.parse(readFileSync(new URL('../data/borders.topojson', import.meta.url), 'utf8')) as Borders

const W = 36000,
  TOP = 84,
  BOTTOM = -56 // 84N takes in the north tips of Greenland and Ellesmere Island
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const K = W / (2 * Math.PI),
  YT = merc(TOP)
const H = Math.round((YT - merc(BOTTOM)) * K)
const proj = ([lon, lat]: number[]): [number, number] => [
  Math.round((lon! + 180) * 100),
  Math.round((YT - merc(Math.max(BOTTOM, Math.min(TOP, lat!)))) * K),
]

function ringPath(ring: number[][]) {
  const pts: [number, number][] = []
  for (const c of ring) {
    const p = proj(c)
    const l = pts[pts.length - 1]
    if (!l || l[0] !== p[0] || l[1] !== p[1]) pts.push(p)
  }
  const first = pts[0],
    last = pts[pts.length - 1]
  if (pts.length > 1 && first![0] === last![0] && first![1] === last![1]) pts.pop()
  if (pts.length < 3) return ''
  let s = 'M' + pts[0]![0] + ' ' + pts[0]![1] + 'l'
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i]![0] - pts[i - 1]![0],
      dy = pts[i]![1] - pts[i - 1]![1]
    s += (i > 1 && dx >= 0 ? ' ' : '') + dx + (dy >= 0 ? ' ' : '') + dy
  }
  return s + 'z'
}

function geomPath(g: GeoJSON.Geometry) {
  if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') throw new Error(`unexpected ${g.type}`)
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  return polys.map((p) => p.map(ringPath).join('')).join('')
}

const NAME: Record<string, string> = {
  'United States of America': 'United States',
  'United Republic of Tanzania': 'Tanzania',
  'Republic of Serbia': 'Serbia',
  'Republic of the Congo': 'Congo',
  'Democratic Republic of the Congo': 'DR Congo',
  'Hong Kong S.A.R.': 'Hong Kong',
  'Macao S.A.R': 'Macau',
  'The Bahamas': 'Bahamas',
  'Czech Republic': 'Czechia',
}
const cname = (a: string) => NAME[a] || a
const plain = (t: string) =>
  t.replace(/ō/g, 'o').replace(/Ō/g, 'O').replace(/ū/g, 'u').replace(/Ū/g, 'U')
const RFIX: Record<string, string> = {
  'DNK|Denmark': 'Capital Region',
  'MEX|Mexico': 'Mexico City',
  'SAU|Eastern': 'Eastern Province',
}
const rname = (p: Shape) =>
  RFIX[p.adm0_a3 + '|' + (p.name_en || p.name)] ||
  plain(p.name_en || p.name || '').replace(' Community Development Council', '')

// Square degrees. Some regions (Kenya's counties) do not share borders exactly,
// and merging them leaves slivers that would draw as lines inside the outline.
const SLIVER = 0.002

function area(ring: number[][]) {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    a += ring[j]![0]! * ring[i]![1]! - ring[i]![0]! * ring[j]![1]!
  return Math.abs(a / 2)
}

/** One country's regions merged into its outline. */
export function outline(borders: Borders, code: string): GeoJSON.MultiPolygon {
  const parts = borders.objects.layer.geometries.filter((g) => g.properties!.adm0_a3 === code)
  const merged = merge(borders, parts)
  return {
    type: 'MultiPolygon',
    coordinates: merged.coordinates.map(([shell, ...holes]) => [
      shell!,
      ...holes.filter((hole) => area(hole) >= SLIVER),
    ]),
  }
}

// New York's own shape, from Natural Earth admin-1 at 1:10m (public domain). The
// borders file has no land at lower Manhattan, so the region comes from here. The
// country outline still comes from the borders file, where the shapes share edges.
const NEW_YORK = { admin: 'United States of America', adm0_a3: 'USA', name: 'New York' }
const readNewYork = (): GeoJSON.Feature<GeoJSON.MultiPolygon> =>
  JSON.parse(readFileSync(new URL('../data/new-york.geojson', import.meta.url), 'utf8'))

// Every shape is a region, so no country is drawn as one shape (C stays empty).
export function buildMap(borders: Borders): PackedMap {
  const newYork = readNewYork()
  const shapes = [
    ...feature(borders, borders.objects.layer).features.filter(
      (f) => !(f.properties.adm0_a3 === NEW_YORK.adm0_a3 && f.properties.name === NEW_YORK.name),
    ),
    {
      type: 'Feature' as const,
      properties: { ...NEW_YORK, type_en: 'State' },
      geometry: newYork.geometry,
    },
  ]
  const R: PackedMap['R'] = shapes
    .map((f): PackedMap['R'][number] => [
      cname(f.properties.admin),
      rname(f.properties),
      f.properties.type_en || '',
      geomPath(f.geometry),
    ])
    .filter((x) => x[3])
  const codes = [...new Set(shapes.map((f) => f.properties.adm0_a3))]
  const O = codes.map((code) => geomPath(outline(borders, code))).filter(Boolean)
  return { W, H, top: TOP, bottom: BOTTOM, C: [], R, O }
}
