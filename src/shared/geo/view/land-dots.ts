// Land as dots, for the globe seen from afar. Needs a canvas, so it lives in the view.
import type { Geo } from '../engine/geo.ts'

type Mask = { w: number; h: number; data: Uint8Array }
type Dots = { v: Float32Array; m: Float32Array; n: number }

const masks = new WeakMap<Geo, Mask>()
const dotSets = new WeakMap<Geo, Map<number, Dots>>()

// land or sea on a coarse grid (2 cells per degree), used to draw the dot globe
function landMask(geo: Geo): Mask {
  const cached = masks.get(geo)
  if (cached) return cached
  const w = 720,
    h = 360,
    cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const cx = cv.getContext('2d')!
  cx.fillStyle = '#fff'
  cx.beginPath()
  geo.FC.concat(geo.FO).forEach((f) =>
    f.rings.forEach((rg) => {
      for (let i = 0; i < rg.n; i++) {
        const g = geo.toGeo(rg.xy[2 * i]!, rg.xy[2 * i + 1]!),
          x = (g[1] + 180) * 2,
          y = (90 - g[0]) * 2
        if (i) cx.lineTo(x, y)
        else cx.moveTo(x, y)
      }
      cx.closePath()
    }),
  )
  cx.fill('evenodd')
  const px = cx.getImageData(0, 0, w, h).data,
    data = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) data[i] = px[4 * i + 3]! > 100 ? 1 : 0
  const mask = { w, h, data }
  masks.set(geo, mask)
  return mask
}

function isLand(geo: Geo, lat: number, lon: number) {
  const m = landMask(geo),
    x = Math.floor(((lon + 540) % 360) * 2),
    y = Math.floor((90 - lat) * 2)
  return y >= 0 && y < m.h && m.data[y * m.w + Math.min(m.w - 1, x)] === 1
}

// land as dots on an even lat/lon grid: points on the sphere (v) and on the flat map (m)
export function landDots(geo: Geo, step: number): Dots {
  const sets = dotSets.get(geo) ?? new Map<number, Dots>()
  dotSets.set(geo, sets)
  const cached = sets.get(step)
  if (cached) return cached
  const v: number[] = [],
    m: number[] = []
  for (let lat = -56; lat <= 82; lat += step) {
    const n = Math.max(1, Math.round((360 * Math.cos(lat * geo.RAD)) / step))
    for (let i = 0; i < n; i++) {
      const lon = -180 + (i * 360) / n
      if (!isLand(geo, lat, lon)) continue
      const u = geo.vec(lat, lon),
        q = geo.toMap(lat, lon)
      v.push(u[0], u[1], u[2])
      m.push(q[0], q[1])
    }
  }
  const dots = { v: new Float32Array(v), m: new Float32Array(m), n: m.length / 2 }
  sets.set(step, dots)
  return dots
}
