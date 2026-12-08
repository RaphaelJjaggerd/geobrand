// For the app server and the rooms service. Reads from disk, so never import it in the browser.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

import { createGeo } from './geo.ts'
import { MAP_FILE } from './map-file.ts'
import type { PackedMap } from './packed-map.ts'

export function loadGeo(dir = process.env.MAP_DIR ?? 'public/map') {
  return createGeo(JSON.parse(readFileSync(join(dir, MAP_FILE), 'utf8')) as PackedMap)
}
