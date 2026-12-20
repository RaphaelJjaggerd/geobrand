// For the app server and the rooms service. Reads from disk, so never import it in the browser.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

import { createGeo } from './geo.ts'
import { MAP_FILE, REGIONS_FILE } from './map-file.ts'
import type { PackedMap, PackedRegions } from './packed-map.ts'

export function loadGeo(dir = process.env.MAP_DIR ?? 'public/map') {
  const read = <T>(file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as T
  const geo = createGeo(read<PackedMap>(MAP_FILE))
  geo.addRegions(read<PackedRegions>(REGIONS_FILE))
  return geo
}
