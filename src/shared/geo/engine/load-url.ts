// For the browser: the map is a static file under /map.
import { createGeo } from './geo.ts'
import { MAP_FILE } from './map-file.ts'
import type { PackedMap } from './packed-map.ts'

export async function fetchGeo(base = '/map') {
  const res = await fetch(`${base}/${MAP_FILE}`)
  if (!res.ok) throw new Error(`map: ${res.status}`)
  return createGeo((await res.json()) as PackedMap)
}
