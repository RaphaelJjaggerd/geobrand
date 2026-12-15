// A hand-made DOM, just enough to see what the view adds and what destroy() takes back.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Geo } from '../engine/geo.ts'
import { loadGeo } from '../engine/load-file.ts'
import { createMap, type MapOptions } from './map-view.ts'
import { mapStyle } from './skin.ts'

class FakeTarget {
  listeners: [string, (e: unknown) => void][] = []
  addEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.push([type, fn])
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners = this.listeners.filter(([t, f]) => t !== type || f !== fn)
  }
  fire(type: string, event: object = {}) {
    const e = { type, target: { closest: () => null }, preventDefault() {}, ...event }
    this.listeners.filter(([t]) => t === type).forEach(([, fn]) => fn(e))
  }
}

// records every drawing call, and every property set as 'set:name'; nothing is drawn
let calls: [string, unknown[]][] = []
type Gradient = { stops: [number, string][]; addColorStop(at: number, color: string): void }
const gradient = (): Gradient => ({
  stops: [],
  addColorStop(at, color) {
    this.stops.push([at, color])
  },
})
const context = () =>
  new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'getImageData'
          ? (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4).fill(255),
            })
          : (...args: unknown[]) => {
              calls.push([String(key), args])
              return gradient()
            },
      set: (_, key, value) => {
        calls.push(['set:' + String(key), [value]])
        return true
      },
    },
  )

class FakeElement extends FakeTarget {
  children: FakeElement[] = []
  parent: FakeElement | null = null
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  className = ''
  hidden = false
  constructor(readonly tag = 'div') {
    super()
  }
  width = 0
  height = 0
  prepend(child: FakeElement) {
    child.parent = this
    this.children.unshift(child)
  }
  appendChild(child: FakeElement) {
    child.parent = this
    this.children.push(child)
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this)
  }
  // the box's size; a test changes it to resize the box
  rect = { width: 390, height: 600 }
  getBoundingClientRect() {
    return { left: 0, top: 0, ...this.rect }
  }
  getContext = context
  setPointerCapture() {}
}

let geo: Geo
let win: FakeTarget
let frames: Map<number, (now: number) => void>
let observers: number

beforeAll(() => {
  geo = loadGeo()
})

beforeEach(() => {
  let id = 0
  frames = new Map()
  observers = 0
  win = new FakeTarget()
  vi.stubGlobal(
    'window',
    Object.assign(win, { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) }),
  )
  vi.stubGlobal('document', { createElement: (tag: string) => new FakeElement(tag) })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        observers++
      }
      disconnect() {
        observers--
      }
    },
  )
  vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => {
    frames.set(++id, fn)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function mount(options: Partial<MapOptions> = {}) {
  const el = new FakeElement()
  const view = createMap(el as unknown as HTMLElement, geo, { style: mapStyle, ...options })
  return { el, view }
}

// a quick drag: leaves a fling running
function flick(el: FakeElement) {
  el.fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 300 })
  el.fire('pointermove', { pointerId: 1, clientX: 200, clientY: 300 })
  el.fire('pointerup', { pointerId: 1, clientX: 200, clientY: 300 })
}

function tap(el: FakeElement, x: number, y: number) {
  el.fire('pointerdown', { pointerId: 1, clientX: x, clientY: y })
  el.fire('pointerup', { pointerId: 1, clientX: x, clientY: y })
}

// runs the one waiting frame
function run(now: number) {
  const [id, fn] = [...frames][0]!
  frames.delete(id)
  fn(now)
}

// replays the recorded calls: what each fill, stroke and fillRect painted, and in which state
function paints() {
  const state: Record<string, unknown> = { globalAlpha: 1 }
  let lines = 0
  const out: {
    op: string
    args: unknown[]
    lines: number
    alpha: unknown
    fill: unknown
    stroke: unknown
    width: unknown
  }[] = []
  for (const [op, args] of calls) {
    if (op.startsWith('set:')) state[op.slice(4)] = args[0]
    else if (op === 'beginPath') lines = 0
    else if (op === 'lineTo') lines++
    else if (op === 'fill' || op === 'stroke' || op === 'fillRect')
      out.push({
        op,
        args,
        lines,
        alpha: state.globalAlpha,
        fill: state.fillStyle,
        stroke: state.strokeStyle,
        width: state.lineWidth,
      })
  }
  return out
}

// px per map unit at which the whole globe fits the 390 by 600 box
const GLOBE_FIT = (0.46 * 390) / (18000 / Math.PI)
const NAIROBI = [-1.29, 36.82] as const

describe('destroy', () => {
  it('leaves no listeners, observers, frames or appended elements', () => {
    const { el, view } = mount()
    view.spin(true)
    flick(el)
    view.animateTo(0, 0, 0.1, 500)
    expect(frames.size).toBe(3)

    view.destroy()

    expect(el.listeners).toEqual([])
    expect(win.listeners).toEqual([])
    expect(observers).toBe(0)
    expect(frames.size).toBe(0)
    expect(el.children).toEqual([])
  })

  it('requests no frame when the view is used afterwards', () => {
    const { view } = mount()
    view.destroy()

    view.spin(true)
    view.animateTo(0, 0, 0.1, 500)
    view.jump('Kenya')

    expect(frames.size).toBe(0)
  })
})

describe('flat map', () => {
  it('returns no pin for a tap above the map', () => {
    const onTap = vi.fn()
    const { el } = mount({ mode: 'flat', onTap })

    tap(el, 195, 5)

    expect(onTap).not.toHaveBeenCalled()
  })

  it('returns the place under a tap on the map', () => {
    const onTap = vi.fn()
    const { el, view } = mount({ mode: 'flat', onTap })
    const nairobi = view.locate(-1.29, 36.82)!

    tap(el, nairobi[0], nairobi[1])

    expect(onTap.mock.calls[0]![0]).toBeCloseTo(-1.29, 4)
    expect(onTap.mock.calls[0]![1]).toBeCloseTo(36.82, 4)
  })

  it('fits two far places inside the box', () => {
    const { view } = mount({ mode: 'flat' })
    const tokyo = { lat: 35.68, lon: 139.69 },
      atlanta = { lat: 33.75, lon: -84.39 }

    view.fit(tokyo, atlanta, 0)

    for (const p of [tokyo, atlanta]) {
      const { x, y } = view.place(p.lat, p.lon)
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(390)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(600)
    }
  })
})

describe('running movement', () => {
  it.each(['setMode', 'reset'] as const)('is stopped by %s', (call) => {
    const { el, view } = mount()
    flick(el)
    view.animateTo(0, 0, 0.1, 500)
    expect(frames.size).toBe(2)

    if (call === 'setMode') view.setMode('flat')
    else view.reset()

    expect(frames.size).toBe(0)
  })
})

describe('flick', () => {
  it('keeps the globe turning, slower and slower, until it stops', () => {
    const { el, view } = mount()
    flick(el)
    const x = () => view.place(20, 15).x
    const atRelease = x()
    const speed = view.speed()
    let now = performance.now()

    run((now += 16))
    expect(x()).toBeGreaterThan(atRelease)
    expect(view.speed()).toBeLessThan(speed)

    for (let i = 0; i < 1000 && frames.size; i++) run((now += 16))
    expect(frames.size).toBe(0)
  })

  it('does not carry on under reduced motion, and neither does the idle spin', () => {
    Object.assign(win, { matchMedia: () => ({ matches: true }) })
    const { el, view } = mount()

    view.spin(true)
    flick(el)

    expect(frames.size).toBe(0)
  })
})

describe('zoom', () => {
  it('goes out below the fit size and stops at the limit', () => {
    const { view } = mount({ zoomOut: 0.35 })
    expect(view.zoom()).toBeCloseTo(1)

    for (let i = 0; i < 10; i++) view.zoomBy(1 / 1.6)

    expect(view.zoom()).toBeCloseTo(0.35)
  })

  // a phone's box shrinks when the browser bar comes back or the screen turns: a globe kept at
  // its old size is wider than the new box and is cut off on four sides
  it('keeps the globe fitted when the box shrinks or grows', () => {
    const { el, view } = mount()

    el.rect = { width: 200, height: 600 }
    view.measure()
    expect(view.zoom()).toBeCloseTo(1)

    el.rect = { width: 390, height: 600 }
    view.measure()
    expect(view.zoom()).toBeCloseTo(1)
  })

  it('keeps how far in the player has zoomed when the box changes', () => {
    const { el, view } = mount()
    view.zoomBy(2)
    const zoomed = view.zoom()
    expect(zoomed).toBeGreaterThan(1.5)

    el.rect = { width: 200, height: 600 }
    view.measure()

    expect(view.zoom()).toBeCloseTo(zoomed)
  })
})

describe('dots', () => {
  it('builds the land mask in the view when the style asks for dots', () => {
    const { view } = mount({ style: { ...mapStyle, dots: { color: '#111', step: 6 } } })

    expect(() => view.setMode('flat')).not.toThrow()
  })
})

describe('marks', () => {
  const nairobi = { lat: -1.29, lon: 36.82 },
    lagos = { lat: 6.52, lon: 3.38 }

  it.each([
    ['flat', 1],
    ['globe', 48],
  ] as const)('draws a dashed line on the %s map in %s steps', (mode, steps) => {
    const { view } = mount({ mode })
    calls = []

    view.setMarks({ line: [nairobi, lagos] })

    const dashed = calls.findIndex(([k, a]) => k === 'setLineDash' && (a[0] as number[]).length)
    const stroked = calls.findIndex(([k], i) => i > dashed && k === 'stroke')
    expect(dashed).toBeGreaterThan(-1)
    expect(calls.slice(dashed, stroked).filter(([k]) => k === 'lineTo')).toHaveLength(steps)
  })

  it('stands a pin on the guess and on each answer, and hides them again', () => {
    const { el, view } = mount({ mode: 'flat' })
    const pins = () => el.children.filter((c) => c.className.startsWith('pin') && !c.hidden)

    view.setMarks({ guess: nairobi, answers: [lagos] })
    expect(pins().map((p) => p.className)).toEqual(['pin guess', 'pin answer'])

    view.setMarks({})
    expect(pins()).toEqual([])
  })

  it('traces the marked region', () => {
    const { view } = mount({ mode: 'flat' })
    const drawn = () => calls.filter(([k]) => k === 'lineTo').length
    calls = []
    view.setMarks({})
    const without = drawn()
    calls = []

    view.setMarks({ guessF: geo.hit(nairobi.lat, nairobi.lon) })

    expect(drawn()).toBeGreaterThan(without)
  })
})

describe('gestures that zoom', () => {
  it.each([
    [-300, 'in'],
    [300, 'out'],
  ])('a wheel of %s zooms %s', (deltaY, way) => {
    const { el, view } = mount()

    el.fire('wheel', { deltaY, clientX: 195, clientY: 300 })

    if (way === 'in') expect(view.zoom()).toBeGreaterThan(1)
    else expect(view.zoom()).toBeLessThan(1)
  })

  it('two fingers moving apart zoom in, and lifting them places no pin', () => {
    const onTap = vi.fn()
    const { el, view } = mount({ onTap })
    const finger = (type: string, pointerId: number, clientX: number) =>
      el.fire(type, { pointerId, clientX, clientY: 300 })

    finger('pointerdown', 1, 150)
    finger('pointerdown', 2, 250)
    finger('pointermove', 2, 350)
    finger('pointerup', 1, 150)
    finger('pointerup', 2, 350)

    expect(view.zoom()).toBeCloseTo(2)
    expect(onTap).not.toHaveBeenCalled()
  })
})

describe('borders', () => {
  const regionStrokes = () =>
    paints().filter((p) => p.op === 'stroke' && p.stroke === mapStyle.region)

  it('draws one outline per country from afar and the regions from a zoom depth', () => {
    calls = []
    const { view } = mount({ mode: 'flat' })
    // the whole world is in the box, so every ring is traced, in its light form
    const points = geo.FO.flatMap((f) => f.rings).reduce((n, r) => n + r.nL - 1, 0)

    expect(regionStrokes()).toEqual([])
    expect(paints().filter((p) => p.op === 'stroke')[1]!.lines).toBe(points)

    view.animateTo(...NAIROBI, 0.099)
    calls = []
    view.render()
    expect(regionStrokes()).toEqual([])

    view.animateTo(...NAIROBI, 0.1)
    calls = []
    view.render()
    expect(regionStrokes()).toHaveLength(1)
    expect(regionStrokes()[0]!.lines).toBeGreaterThan(0)
  })

  it.each(['globe', 'flat'] as const)(
    'draws country and region borders on the one canvas as %s',
    (mode) => {
      const { el, view } = mount({ mode: mode === 'globe' ? 'flat' : 'globe' })
      view.setMode(mode)
      view.animateTo(...NAIROBI, 0.2)
      calls = []

      view.render()

      const drawn = paints().filter((p) => p.op === 'stroke' && p.lines > 0)
      expect(drawn.map((p) => [p.stroke, p.width])).toEqual([
        [mapStyle.region, mapStyle.regionW], // regions
        [mapStyle.border, mapStyle.borderW], // outlines of countries with regions
      ])
      expect(el.children.filter((c) => c.tag === 'canvas')).toHaveLength(1)
    },
  )
})

describe('dots and land', () => {
  it('fades the dots into solid land as you zoom in', () => {
    const { view } = mount({ style: { ...mapStyle, dots: { color: '#abc', step: 6 } } })
    const at = (scale: number) => {
      view.animateTo(...NAIROBI, scale)
      calls = []
      view.render()
      const alpha = (color: string) =>
        paints().find((p) => p.op === 'fill' && p.fill === color)?.alpha
      return { dots: alpha('#abc'), land: alpha(mapStyle.land) }
    }

    expect(at(GLOBE_FIT)).toEqual({ dots: 1, land: 0 })
    const half = at((GLOBE_FIT * 1.15 + 0.1) / 2)
    expect(half.dots).toBeCloseTo(0.5)
    expect(half.land).toBeCloseTo(0.5)
    expect(at(0.1)).toEqual({ dots: undefined, land: 1 })
  })
})

describe('flat map edges', () => {
  it('fade into the sea at the top and the bottom', () => {
    calls = []
    const { view } = mount({ mode: 'flat' })
    const top = view.place(...geo.toGeo(geo.W / 2, 0)).y,
      bottom = view.place(...geo.toGeo(geo.W / 2, geo.H)).y
    const sea = mapStyle.sea!

    const rects = paints().filter((p) => p.op === 'fillRect')
    const solid = rects.filter((p) => p.fill === sea).map((p) => p.args as number[])
    const faded = rects.filter((p) => p.fill !== sea)
    const gradients = calls.filter(([k]) => k === 'createLinearGradient').map(([, a]) => a)

    // solid sea down to the top edge and from the bottom edge on
    expect(solid[0]![1]! + solid[0]![3]!).toBeCloseTo(top)
    expect(solid[1]![1]).toBeCloseTo(bottom)
    // each gradient runs from solid sea at the edge to clear inside the map
    expect(faded.map((p) => (p.fill as Gradient).stops)).toEqual([
      [
        [0, sea],
        [1, sea + '00'],
      ],
      [
        [0, sea],
        [1, sea + '00'],
      ],
    ])
    expect(gradients[0]![1]).toBeCloseTo(top)
    expect(gradients[0]![3]).toBeGreaterThan(top)
    expect(gradients[1]![1]).toBeCloseTo(bottom)
    expect(gradients[1]![3]).toBeLessThan(bottom)
  })
})

describe('idle spin', () => {
  it('turns the globe and eases the tilt back', () => {
    const onTap = vi.fn()
    const { el, view } = mount({ tilt: 20, onTap })
    // the place at the middle of the box
    const centre = () => {
      tap(el, 195, 300)
      return onTap.mock.lastCall as [number, number]
    }
    view.animateTo(60, 0, GLOBE_FIT)
    view.spin(true)
    let now = performance.now()

    run((now += 40))
    const [lat, lon] = centre()
    expect(lat).toBeLessThan(60)
    expect(lat).toBeGreaterThan(55)
    expect(lon).toBeGreaterThan(0)
    expect(view.idle()).toBe(false)

    for (let i = 0; i < 150; i++) run((now += 40))
    expect(centre()[0]).toBeCloseTo(20, 1)
    expect(view.idle()).toBe(true)
  })
})

describe('insets', () => {
  const insets = () => ({ bottom: 300, left: 100 })

  it('centre and fit the globe in the space left free', () => {
    calls = []
    mount({ insets })

    const [x, y, radius] = calls.find(([k]) => k === 'arc')![1] as number[]
    expect([x, y]).toEqual([245, 150])
    expect(radius).toBeCloseTo(0.46 * 290)
  })

  it('fit the whole flat map in the space left free', () => {
    const { view } = mount({ mode: 'flat', insets })

    const a = view.place(...geo.toGeo(0, 0)),
      b = view.place(...geo.toGeo(geo.W, geo.H))

    expect(a.x).toBeGreaterThanOrEqual(100 - 1e-6)
    expect(b.x).toBeLessThanOrEqual(390 + 1e-6)
    expect(a.y).toBeGreaterThanOrEqual(-1e-6)
    expect(b.y).toBeLessThanOrEqual(300 + 1e-6)
    expect((a.x + b.x) / 2).toBeCloseTo(245)
    expect((a.y + b.y) / 2).toBeCloseTo(150)
  })
})

describe('zoom-in cap', () => {
  it('stops zooming in at 0.9 px per map unit', () => {
    const { view } = mount()

    for (let i = 0; i < 20; i++) view.zoomBy(1.6)

    expect(view.zoom()).toBeCloseTo(0.9 / GLOBE_FIT)
  })
})

describe('dragging the flat map', () => {
  it('pans it with the pointer', () => {
    const { el, view } = mount({ mode: 'flat' })
    view.zoomBy(10)
    const start = view.place(...NAIROBI)

    el.fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 300 })
    el.fire('pointermove', { pointerId: 1, clientX: 150, clientY: 330 })

    const after = view.place(...NAIROBI)
    expect(after.x - start.x).toBeCloseTo(50)
    expect(after.y - start.y).toBeCloseTo(30)
  })
})

describe('jump', () => {
  // where the country's centre is drawn, in the box's pixels
  function centreOf(view: ReturnType<typeof mount>['view'], name: string) {
    const k = geo.COUNTRY[name]!
    const [lat, lon] = geo.toGeo(k.mx, k.my)
    return view.place(lat, lon)
  }

  it('animates to the country and ends with it at the middle of the box', () => {
    const { view } = mount()
    const before = centreOf(view, 'Kenya')
    expect(Math.hypot(before.x - 195, before.y - 300)).toBeGreaterThan(50)

    view.jump('Kenya')
    expect(frames.size).toBe(1)
    let now = performance.now()
    for (let i = 0; i < 200 && frames.size; i++) run((now += 16))

    const after = centreOf(view, 'Kenya')
    expect(after.x).toBeCloseTo(195, 0)
    expect(after.y).toBeCloseTo(300, 0)
  })

  it('goes there at once under reduced motion', () => {
    Object.assign(win, { matchMedia: () => ({ matches: true }) })
    const { view } = mount()

    view.jump('Kenya')

    expect(frames.size).toBe(0)
    const after = centreOf(view, 'Kenya')
    expect(after.x).toBeCloseTo(195, 0)
    expect(after.y).toBeCloseTo(300, 0)
  })

  it('does nothing for a name the map does not have', () => {
    const { view } = mount()
    const before = view.place(0, 0)

    view.jump('Atlantis')

    expect(frames.size).toBe(0)
    expect(view.place(0, 0)).toEqual(before)
  })
})
