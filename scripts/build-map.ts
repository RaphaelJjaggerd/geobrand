// `pnpm map:build`: writes public/map/map.<content hash>.json and the module that
// names it. Both are committed, so run it only when the borders, the New York shape or the build change.
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

import { buildMap, readBorders } from './map.ts'

const root = new URL('../', import.meta.url)
const dir = new URL('public/map/', root)
const text = JSON.stringify(buildMap(readBorders()))
const name = `map.${createHash('sha256').update(text).digest('hex').slice(0, 8)}.json`

rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
writeFileSync(new URL(name, dir), text)
writeFileSync(
  new URL('src/shared/geo/engine/map-file.ts', root),
  `// Written by \`pnpm map:build\`: the map's file name in public/map (MAP_DIR).\nexport const MAP_FILE = '${name}'\n`,
)
console.log(`${name}: ${Buffer.byteLength(text)} bytes, ${gzipSync(text).length} gzipped`)
