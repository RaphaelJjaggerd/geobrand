// The rule every save of a location follows (PRD §3.3): the region comes from the
// map, and a point that misses land or lands in another country is refused.
import type { Geo } from '../shared/geo/engine/geo.ts'

export type LocationCheck = { ok: true; region: string } | { ok: false; found: string | null }

export function checkLocation(
  geo: Pick<Geo, 'hit'>,
  lat: number,
  lon: number,
  country: string,
): LocationCheck {
  const feature = geo.hit(lat, lon)
  if (feature?.c !== country) return { ok: false, found: feature?.c ?? null }
  return { ok: true, region: feature.r }
}
