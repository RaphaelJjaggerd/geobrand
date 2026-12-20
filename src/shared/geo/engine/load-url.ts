// For the browser: the map is two static files under /map. The first (outlines) is enough to
// draw the globe from afar; the regions follow and are added to the same geo.
import { createGeo, type Geo } from './geo.ts'
import { MAP_FILE, REGIONS_FILE } from './map-file.ts'
import type { PackedMap, PackedRegions } from './packed-map.ts'

async function getJson<T>(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`map: ${res.status}`)
  return (await res.json()) as T
}

/** The geo from the outlines file, and a promise that settles once its regions are in. */
export async function fetchOutlines(base = '/map'): Promise<{ geo: Geo; regions: Promise<Geo> }> {
  const geo = createGeo(await getJson<PackedMap>(`${base}/${MAP_FILE}`))
  const regions = getJson<PackedRegions>(`${base}/${REGIONS_FILE}`).then((r) => {
    geo.addRegions(r)
    return geo
  })
  regions.catch(() => {}) // the caller decides whether to wait; this keeps it from going unhandled
  return { geo, regions }
}

/** The whole map: outlines and regions. */
export async function fetchGeo(base = '/map') {
  return (await fetchOutlines(base)).regions
}
