// `pnpm map:build`: writes public/map/map.<hash>.json (outlines) and regions.<hash>.json, and
// the module that names them. All are committed, so run it only when the borders, the New York
// shape or the build change.
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

import { buildMap, readBorders, splitMap } from './map.ts'

const root = new URL('../', import.meta.url)
const dir = new URL('public/map/', root)
const { outlines, regions } = splitMap(buildMap(readBorders()))
const hashed = (prefix: string, text: string) =>
  `${prefix}.${createHash('sha256').update(text).digest('hex').slice(0, 8)}.json`
const texts = [JSON.stringify(outlines), JSON.stringify(regions)]
const names = [hashed('map', texts[0]!), hashed('regions', texts[1]!)]

rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
names.forEach((n, i) => writeFileSync(new URL(n, dir), texts[i]!))
writeFileSync(
  new URL('src/shared/geo/engine/map-file.ts', root),
  `// Written by \`pnpm map:build\`: the map's file names in public/map (MAP_DIR).\nexport const MAP_FILE = '${names[0]}'\nexport const REGIONS_FILE = '${names[1]}'\n`,
)
names.forEach((n, i) =>
  console.log(`${n}: ${Buffer.byteLength(texts[i]!)} bytes, ${gzipSync(texts[i]!).length} gzipped`),
)
