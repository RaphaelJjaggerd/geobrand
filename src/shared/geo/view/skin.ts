// Sticker map: the colours of the playable map and the home globe.
export type MapStyle = {
  globe: string
  globeShade?: string
  rim?: string
  rimW?: number
  sea?: string // 6-digit hex: the flat map's fade appends '00' to it
  land: string
  border: string
  borderW: number
  region: string
  regionW: number
  guessFill: string
  guessStroke: string
  answerFill: string
  answerStroke: string
  markW: number
  line: string
  lineW?: number
  lineDash?: number[]
  dots?: { color: string; step?: number }
}

export const mapStyle: MapStyle = {
  globe: '#5f8aff',
  rim: '#111',
  rimW: 3,
  sea: '#3d6bff', // the page blue, so the flat map melts into it
  land: '#c8f560',
  border: '#111',
  borderW: 1.8,
  region: 'rgba(17,17,17,.42)',
  regionW: 0.8,
  guessFill: '#ffffff',
  guessStroke: '#111',
  answerFill: '#ffd43b',
  answerStroke: '#111',
  markW: 2.5,
  line: '#111',
  lineW: 3,
  lineDash: [1, 8],
}

// the home globe is the same map, slowly turning (start it with spin(true)). Drag or flick it.
export const homeGlobe = {
  style: mapStyle,
  mode: 'globe',
  zoom: false,
  fill: 0.47,
  tilt: 18,
} as const
