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

// every drawing call does nothing; createGradient and getImageData return what is read back
let calls: [string, unknown[]][] = []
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
              return { addColorStop() {} }
            },
      set: () => true,
    },
  )

class FakeElement extends FakeTarget {
  children: FakeElement[] = []
  parent: FakeElement | null = null
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  className = ''
  hidden = false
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
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 390, height: 600 }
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
  vi.stubGlobal('document', { createElement: () => new FakeElement() })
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
  // runs the one waiting frame
  function run(now: number) {
    const [id, fn] = [...frames][0]!
    frames.delete(id)
    fn(now)
  }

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
