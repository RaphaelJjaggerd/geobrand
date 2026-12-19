import { MAP_FILE } from '~/shared/geo/engine/map-file'

// The home globe's map, as a link the page head can carry: the download starts with the page,
// not when the globe is mounted.
export const mapPreload = {
  rel: 'preload',
  href: `/map/${MAP_FILE}`,
  as: 'fetch',
  crossOrigin: 'anonymous',
} as const
