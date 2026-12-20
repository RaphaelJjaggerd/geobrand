// The playable map. One canvas drawn as a globe or flat, with real country and region borders.
// `style` holds every colour and line width, so each skin restyles the map without touching this file.
// style.dots = { color, step } draws land as dots from afar; zooming in fades them into solid land with region borders.
// Drag and let go to flick: the globe keeps spinning and slows down like a real one.
// Call destroy() when the element goes away.
import type { Feature, Geo } from '../engine/geo.ts'
import { landDots } from './land-dots.ts'
import type { MapStyle } from './skin.ts'

export type MapMode = 'globe' | 'flat'
export type Place = { lat: number; lon: number }
export type Insets = { top?: number; bottom?: number; left?: number; right?: number }
export type Marks = {
  guess: Place | null
  guessF: Feature | null
  answers: Place[]
  answerFs: Feature[]
  line: [Place, Place] | null
}
export type MapOptions = {
  style: MapStyle
  mode?: MapMode
  interactive?: boolean
  zoom?: boolean
  fill?: number
  zoomOut?: number
  tilt?: number
  insets?: () => Insets
  onTap?: (lat: number, lon: number) => void
}
export type MapView = ReturnType<typeof createMap>

const SMAX = 0.9,
  DEEP = 0.1 // s = px per map unit; region borders show from DEEP

const noMarks = (): Marks => ({
  guess: null,
  guessF: null,
  answers: [],
  answerFs: [],
  line: null,
})

export function createMap(el: HTMLElement, G: Geo, opts: MapOptions) {
  const { W, H, RAD, HALF, FC, FR, FO } = G
  const GK = 18000 / Math.PI // globe radius in px = s * GK
  const reduce = window.matchMedia('(prefers-reduced-motion:reduce)').matches

  const st = opts.style,
    cv = document.createElement('canvas'),
    ctx = cv.getContext('2d')!
  el.prepend(cv)
  const pin = (cls: string) => {
    const d = document.createElement('div')
    d.className = 'pin ' + cls
    d.hidden = true
    el.appendChild(d)
    return d
  }
  const pinG = pin('guess'),
    pinA = pin('answer'),
    pinA2 = pin('answer')
  let buf = new Float32Array(G.maxN() * 2)
  let mode: MapMode = opts.mode || 'globe',
    bw = 0,
    bh = 0,
    dpr = 1,
    s = 0,
    cx = W / 2,
    cy = H / 2,
    lon0 = 15,
    lat0 = 20,
    anim = 0,
    spinId = 0,
    destroyed = false
  let m00 = 0,
    m01 = 0,
    m10 = 0,
    m11 = 0,
    m12 = 0,
    m20 = 0,
    m21 = 0,
    m22 = 0,
    GR = 1,
    viewAng = HALF,
    light = false
  const DOTS = st.dots ? landDots(G, st.dots.step || 1.3) : null
  let dragging = false,
    flingId = 0,
    vx = 0,
    vy = 0
  const tilt = opts.tilt === undefined ? 20 : opts.tilt
  lat0 = tilt
  let marks = noMarks()

  // insets: the parts of the box covered by cards. The map centres in what is left and fits inside it, so nothing is cut.
  let CX = 0,
    CY = 0,
    iT = 0,
    iB = 0,
    iL = 0,
    iR = 0
  function frame() {
    const i = opts.insets ? opts.insets() : null
    iT = i ? i.top || 0 : 0
    iB = i ? i.bottom || 0 : 0
    iL = i ? i.left || 0 : 0
    iR = i ? i.right || 0 : 0
    if (iT + iB > bh * 0.8) {
      iT = iB = 0
    }
    CX = (bw + iL - iR) / 2
    CY = (bh + iT - iB) / 2
  }
  const aw = () => bw - iL - iR,
    ah = () => bh - iT - iB
  // sFit: the whole world fits the free space. sMin lets you zoom out further than that.
  const sFit = () =>
    mode === 'globe'
      ? ((opts.fill || 0.46) * Math.min(aw(), ah())) / GK
      : Math.min(aw() / W, ah() / H)
  const sMin = () => sFit() * (opts.zoomOut || 0.4)
  function clampView() {
    s = Math.max(sMin(), Math.min(SMAX, s))
    if (mode === 'flat') {
      // the map can be dragged until its edge reaches the free space, never past it
      const l = (CX - iL) / s,
        r = (bw - iR - CX) / s,
        t = (CY - iT) / s,
        b = (bh - iB - CY) / s
      cx = l + r >= W ? W / 2 : Math.max(l, Math.min(W - r, cx))
      cy = t + b >= H ? H / 2 : Math.max(t, Math.min(H - b, cy))
    } else {
      lat0 = Math.max(-70, Math.min(80, lat0))
      lon0 = ((lon0 + 540) % 360) - 180
      const l = lon0 * RAD,
        p = lat0 * RAD,
        sl = Math.sin(l),
        cl = Math.cos(l),
        sp = Math.sin(p),
        cp = Math.cos(p)
      m00 = -sl
      m01 = cl
      m10 = -sp * cl
      m11 = -sp * sl
      m12 = cp
      m20 = cp * cl
      m21 = cp * sl
      m22 = sp
      GR = s * GK
    }
  }
  const centre = () => (mode === 'flat' ? G.toGeo(cx, cy) : ([lat0, lon0] as const))
  function setCentre(lat: number, lon: number) {
    if (mode === 'flat') {
      const m = G.toMap(lat, lon)
      cx = m[0]
      cy = m[1]
    } else {
      lat0 = lat
      lon0 = lon
    }
  }
  function project(lat: number, lon: number): [number, number] | null {
    if (mode === 'flat') {
      const m = G.toMap(lat, lon)
      return [(m[0] - cx) * s + CX, (m[1] - cy) * s + CY]
    }
    const u = G.vec(lat, lon)
    if (m20 * u[0] + m21 * u[1] + m22 * u[2] < 0) return null
    return [CX + GR * (m00 * u[0] + m01 * u[1]), CY - GR * (m10 * u[0] + m11 * u[1] + m12 * u[2])]
  }
  function unproject(px: number, py: number): [number, number] | null {
    if (mode === 'flat') {
      const x = cx + (px - CX) / s,
        y = cy + (py - CY) / s
      if (x < 0 || x > W || y < 0 || y > H) return null // beside the map there is no place
      return G.toGeo(x, y)
    }
    const x = (px - CX) / GR,
      y = -(py - CY) / GR,
      q = x * x + y * y
    if (q > 1) return null
    const z = Math.sqrt(1 - q),
      X = m00 * x + m10 * y + m20 * z,
      Y = m01 * x + m11 * y + m21 * z,
      Z = m12 * y + m22 * z
    return [Math.asin(Math.max(-1, Math.min(1, Z))) / RAD, Math.atan2(Y, X) / RAD]
  }
  function traceFlat(f: Feature) {
    const b = f.bbox,
      x0 = cx - bw / (2 * s),
      y0 = cy - bh / (2 * s)
    if (b[2] < x0 || b[0] > x0 + bw / s || b[3] < y0 || b[1] > y0 + bh / s) return
    const ox = CX - cx * s,
      oy = CY - cy * s
    for (const rg of f.rings) {
      const xy = light ? rg.xyL : rg.xy,
        n = light ? rg.nL : rg.n
      ctx.moveTo(xy[0]! * s + ox, xy[1]! * s + oy)
      for (let i = 1; i < n; i++) ctx.lineTo(xy[2 * i]! * s + ox, xy[2 * i + 1]! * s + oy)
      ctx.closePath()
    }
  }
  const MIN_STEP2 = 2.25
  // how far a ring reaches from its first point (a chord on the unit sphere), found once
  const reach = new WeakMap<object, number>()
  function ringReach(rg: { v: Float32Array; n: number }) {
    let r = reach.get(rg)
    if (r === undefined) {
      r = 0
      for (let i = 1; i < rg.n; i++)
        r = Math.max(
          r,
          Math.hypot(
            rg.v[3 * i]! - rg.v[0]!,
            rg.v[3 * i + 1]! - rg.v[1]!,
            rg.v[3 * i + 2]! - rg.v[2]!,
          ),
        )
      reach.set(rg, r)
    }
    return r
  }
  let cull = false // the base land pass leaves out rings under 2.5 px across; marks never do
  function traceGlobe(f: Feature) {
    const c = f.cv,
      ang = Math.acos(Math.max(-1, Math.min(1, m20 * c[0] + m21 * c[1] + m22 * c[2])))
    if (ang - f.rad > HALF || ang - f.rad > viewAng) return
    const safe = ang + f.rad < HALF - 0.01,
      ox = CX,
      oy = CY
    for (const rg of f.rings) {
      if (cull && 2 * GR * ringReach(rg) < 5) continue
      const v = light ? rg.vL : rg.v,
        n = light ? rg.nL : rg.n
      if (buf.length < 2 * n) buf = new Float32Array(2 * n) // regions that arrive later can have longer rings
      let vis = safe
      for (let i = 0; i < n; i++) {
        const X = v[3 * i]!,
          Y = v[3 * i + 1]!,
          Z = v[3 * i + 2]!
        let x = m00 * X + m01 * Y,
          y = m10 * X + m11 * Y + m12 * Z
        if (!safe) {
          if (m20 * X + m21 * Y + m22 * Z < 0) {
            const q = 1 / Math.sqrt(x * x + y * y || 1e-12)
            x *= q
            y *= q
          } // hidden points slide to the rim
          else vis = true
        }
        buf[2 * i] = ox + GR * x
        buf[2 * i + 1] = oy - GR * y
      }
      if (!vis) continue
      let lx = buf[0]!,
        ly = buf[1]!
      ctx.moveTo(lx, ly)
      for (let i = 1; i < n; i++) {
        const x = buf[2 * i]!,
          y = buf[2 * i + 1]!
        // a point under 1.5 px from the last one draws almost nothing and costs raster time
        if (i < n - 1 && (x - lx) * (x - lx) + (y - ly) * (y - ly) < MIN_STEP2) continue
        ctx.lineTo(x, y)
        lx = x
        ly = y
      }
      ctx.closePath()
    }
  }
  function putPin(d: HTMLElement, p: Place | null) {
    const q = p && project(p.lat, p.lon)
    if (!q) {
      d.hidden = true
      return
    }
    d.hidden = false
    d.style.transform = 'translate(' + q[0].toFixed(1) + 'px,' + q[1].toFixed(1) + 'px)'
  }
  function render() {
    if (!bw) return
    clampView()
    const globe = mode === 'globe',
      trace = globe ? traceGlobe : traceFlat,
      deep = s >= DEEP
    const hd = Math.hypot(bw, bh) / 2
    viewAng = hd >= GR ? HALF : Math.asin(hd / GR)
    light = s < 0.045
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, bw, bh)
    ctx.lineJoin = 'round'
    ctx.setLineDash([])
    if (globe) {
      let body: string | CanvasGradient = st.globe
      if (st.globeShade) {
        body = ctx.createRadialGradient(CX - GR * 0.45, CY - GR * 0.5, GR * 0.05, CX, CY, GR * 1.05)
        body.addColorStop(0, st.globe)
        body.addColorStop(1, st.globeShade)
      }
      ctx.beginPath()
      ctx.arc(CX, CY, GR, 0, 7)
      ctx.fillStyle = body
      ctx.fill()
    }
    // dots from afar, solid land up close: t runs 0 -> 1 as you zoom in
    let t = 1
    if (DOTS) {
      const a = sFit() * 1.15,
        b = Math.max(DEEP, sFit() * 2.4)
      t = Math.max(0, Math.min(1, (s - a) / (b - a)))
      if (t < 1) {
        const gap = (st.dots!.step || 1.3) * (globe ? RAD * GR : 100 * s),
          r = Math.max(0.8, Math.min(2.4, gap * 0.27))
        ctx.beginPath()
        if (globe) {
          const v = DOTS.v,
            ox = CX,
            oy = CY
          for (let i = 0; i < v.length; i += 3) {
            const X = v[i]!,
              Y = v[i + 1]!,
              Z = v[i + 2]!
            if (m20 * X + m21 * Y + m22 * Z < 0.03) continue
            const x = ox + GR * (m00 * X + m01 * Y),
              y = oy - GR * (m10 * X + m11 * Y + m12 * Z)
            if (x < -4 || y < -4 || x > bw + 4 || y > bh + 4) continue
            ctx.moveTo(x + r, y)
            ctx.arc(x, y, r, 0, 7)
          }
        } else {
          const m = DOTS.m,
            ox = CX - cx * s,
            oy = CY - cy * s
          for (let i = 0; i < m.length; i += 2) {
            const x = m[i]! * s + ox,
              y = m[i + 1]! * s + oy
            if (x < -4 || y < -4 || x > bw + 4 || y > bh + 4) continue
            ctx.moveTo(x + r, y)
            ctx.arc(x, y, r, 0, 7)
          }
        }
        ctx.globalAlpha = 1 - t
        ctx.fillStyle = st.dots!.color
        ctx.fill()
        ctx.globalAlpha = 1
      }
    }
    const fillA = t,
      lineA = DOTS ? 0.3 + 0.7 * t : 1
    // land: countries without regions, then countries with regions (one outline from afar, every region up close)
    ctx.beginPath()
    cull = true
    FC.forEach(trace)
    ctx.fillStyle = st.land
    ctx.globalAlpha = fillA
    ctx.fill('evenodd')
    ctx.globalAlpha = lineA
    ctx.strokeStyle = st.border
    ctx.lineWidth = deep ? st.borderW : Math.min(1, st.borderW * 0.6)
    ctx.stroke()
    ctx.beginPath()
    ;(deep ? FR : FO).forEach(trace)
    cull = false
    ctx.globalAlpha = fillA
    ctx.fill('evenodd')
    ctx.globalAlpha = lineA
    ctx.strokeStyle = deep ? st.region : st.border
    ctx.lineWidth = deep ? st.regionW : Math.min(1, st.borderW * 0.6)
    ctx.stroke()
    ctx.globalAlpha = 1
    if (!globe && st.sea) {
      const clear = st.sea + '00'
      const top = (0 - cy) * s + CY,
        bot = (H - cy) * s + CY,
        f = Math.max(10, 0.06 * H * s)
      let g = ctx.createLinearGradient(0, top, 0, top + f)
      g.addColorStop(0, st.sea)
      g.addColorStop(1, clear)
      ctx.fillStyle = st.sea
      ctx.fillRect(0, 0, bw, Math.max(0, top))
      ctx.fillStyle = g
      ctx.fillRect(0, top, bw, f)
      g = ctx.createLinearGradient(0, bot, 0, bot - f * 0.5)
      g.addColorStop(0, st.sea)
      g.addColorStop(1, clear)
      ctx.fillStyle = st.sea
      ctx.fillRect(0, bot, bw, bh)
      ctx.fillStyle = g
      ctx.fillRect(0, bot - f * 0.5, bw, f * 0.5)
    }
    // the pinned region, and after the reveal the right one
    const paint = (list: Feature[], fill: string, stroke: string) => {
      if (!list.length) return
      ctx.beginPath()
      list.forEach(trace)
      ctx.fillStyle = fill
      ctx.fill('evenodd')
      ctx.strokeStyle = stroke
      ctx.lineWidth = st.markW
      ctx.stroke()
    }
    paint(marks.guessF ? [marks.guessF] : [], st.guessFill, st.guessStroke)
    paint(marks.answerFs, st.answerFill, st.answerStroke)
    if (deep) {
      ctx.beginPath()
      FO.forEach(trace)
      ctx.strokeStyle = st.border
      ctx.lineWidth = st.borderW
      ctx.stroke()
    }
    if (globe && st.rim) {
      ctx.beginPath()
      ctx.arc(CX, CY, GR, 0, 7)
      ctx.strokeStyle = st.rim
      ctx.lineWidth = st.rimW || 1
      ctx.stroke()
    }
    // dashed line from the pin to the answer: straight when flat, a great circle on the globe
    if (marks.line) {
      const line = marks.line
      const a = G.vec(line[0].lat, line[0].lon),
        b = G.vec(line[1].lat, line[1].lon),
        steps = globe ? 48 : 1
      let up = false
      ctx.beginPath()
      ctx.setLineDash(st.lineDash || [4, 5])
      for (let i = 0; i <= steps; i++) {
        const t = i / steps,
          x = a[0] + (b[0] - a[0]) * t,
          y = a[1] + (b[1] - a[1]) * t,
          z = a[2] + (b[2] - a[2]) * t,
          l = Math.hypot(x, y, z) || 1
        const end = line[i ? 1 : 0]
        const p = globe
          ? project(Math.asin(z / l) / RAD, Math.atan2(y, x) / RAD)
          : project(end.lat, end.lon)
        if (!p) {
          up = false
          continue
        }
        if (up) ctx.lineTo(p[0], p[1])
        else ctx.moveTo(p[0], p[1])
        up = true
      }
      ctx.strokeStyle = st.line
      ctx.lineWidth = st.lineW || 1.5
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.setLineDash([])
    }
    putPin(pinG, marks.guess)
    putPin(pinA, marks.answers[0] || null)
    putPin(pinA2, marks.answers[1] || null)
  }
  function measure() {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return false
    const nd = window.devicePixelRatio || 1,
      first = !bw,
      // the zoom against the old fit, kept as the box changes: a globe left at its old size
      // when a phone's box shrinks is wider than the box and cut off on four sides
      zoomed = first || !s || !(sFit() > 0) ? 0 : s / sFit()
    if (r.width !== bw || r.height !== bh || nd !== dpr) {
      bw = r.width
      bh = r.height
      dpr = nd
      cv.width = Math.round(bw * dpr)
      cv.height = Math.round(bh * dpr)
      cv.style.width = bw + 'px'
      cv.style.height = bh + 'px'
    }
    frame()
    s = zoomed ? zoomed * sFit() : sFit()
    render()
    return true
  }
  // stop a running animation and a fling: both move the centre of the mode they started in
  function halt() {
    cancelAnimationFrame(anim)
    cancelAnimationFrame(flingId)
    flingId = 0
    vx = vy = 0
  }
  function animateTo(lat: number, lon: number, ts: number, ms?: number) {
    if (destroyed) return
    cancelAnimationFrame(anim)
    ts = Math.max(sMin(), Math.min(SMAX, ts))
    if (reduce || !ms) {
      setCentre(lat, lon)
      s = ts
      render()
      return
    }
    const flat = mode === 'flat',
      from: [number, number] = flat ? [cx, cy] : [lat0, lon0],
      to: [number, number] = flat
        ? G.toMap(lat, lon)
        : [lat, lon0 + (((lon - lon0 + 540) % 360) - 180)]
    const l0 = Math.log(s),
      l1 = Math.log(ts),
      t0 = performance.now()
    ;(function step(now: number) {
      const t = Math.min(1, (now - t0) / ms),
        e = 1 - Math.pow(1 - t, 3),
        a = from[0] + (to[0] - from[0]) * e,
        b = from[1] + (to[1] - from[1]) * e
      if (flat) {
        cx = a
        cy = b
      } else {
        lat0 = a
        lon0 = b
      }
      s = Math.exp(l0 + (l1 - l0) * e)
      render()
      if (t < 1) anim = requestAnimationFrame(step)
    })(t0)
  }
  function zoomBy(f: number, px?: number, py?: number) {
    if (mode === 'flat' && px !== undefined && py !== undefined) {
      const mx = cx + (px - CX) / s,
        my = cy + (py - CY) / s
      s = Math.max(sMin(), Math.min(SMAX, s * f))
      cx = mx - (px - CX) / s
      cy = my - (py - CY) / s
    } else s *= f
    render()
  }
  function setMode(m: MapMode) {
    halt()
    const c = centre(),
      atMin = bw && s <= sFit() * 1.05
    mode = m
    el.dataset.mode = m
    if (!bw) return
    setCentre(c[0], c[1])
    if (atMin) s = sFit()
    render()
  }
  function jump(name: string) {
    const k = G.COUNTRY[name]
    if (!k || !bw) return
    const g = G.toGeo(k.mx, k.my)
    animateTo(g[0], g[1], (0.55 * Math.min(aw(), ah())) / (Math.sqrt(k.area) * 1.4), 450)
  }
  // show two places at once: centre between them, zoomed so both fit
  function fit(a: Place, b: Place, ms = 600) {
    if (!bw) return
    if (mode === 'flat') {
      // the flat map is not the sphere: measure between the two points as drawn
      const p = G.toMap(a.lat, a.lon),
        q = G.toMap(b.lat, b.lon),
        mid = G.toGeo((p[0] + q[0]) / 2, (p[1] + q[1]) / 2),
        wide = Math.max(300, Math.abs(p[0] - q[0])),
        high = Math.max(300, Math.abs(p[1] - q[1]))
      animateTo(mid[0], mid[1], 0.64 * Math.min(aw() / wide, ah() / high), ms)
      return
    }
    const u = G.vec(a.lat, a.lon),
      v = G.vec(b.lat, b.lon),
      x = u[0] + v[0],
      y = u[1] + v[1],
      z = u[2] + v[2],
      l = Math.hypot(x, y, z) || 1
    const deg = Math.max(3, G.km(a.lat, a.lon, b.lat, b.lon) / 111)
    animateTo(
      Math.asin(z / l) / RAD,
      Math.atan2(y, x) / RAD,
      (0.32 * Math.min(aw(), ah())) / (deg * 100),
      ms,
    )
  }
  function reset() {
    halt()
    cx = W / 2
    cy = H / 2
    s = sFit()
    render()
  }
  // while the spin loop runs it draws every frame, so a drag or fling only moves the view
  let spinning = false
  const draw = () => {
    if (!spinning) render()
  }
  function spin(on: boolean) {
    cancelAnimationFrame(spinId)
    spinning = false
    if (!on || reduce || destroyed) return
    spinning = true
    let last = performance.now()
    ;(function step(now: number) {
      const dt = Math.min(40, now - last)
      last = now
      if (!dragging && !flingId) {
        lon0 += dt * 0.006
        lat0 += (tilt - lat0) * (1 - Math.exp(-dt / 600))
      }
      render()
      spinId = requestAnimationFrame(step)
    })(last)
  }

  function nudge(dx: number, dy: number) {
    if (mode === 'flat') {
      cx -= dx / s
      cy -= dy / s
    } else {
      lon0 -= dx / GR / RAD / Math.max(0.35, Math.cos(lat0 * RAD))
      lat0 += dy / GR / RAD
    }
  }
  // let go while moving and it keeps going, slowing down like a real globe
  function fling() {
    cancelAnimationFrame(flingId)
    flingId = 0
    if (reduce || Math.hypot(vx, vy) < 0.12) return
    const tau = mode === 'globe' ? 900 : 320
    let last = performance.now()
    flingId = requestAnimationFrame(function step(now) {
      const dt = Math.min(40, now - last)
      last = now
      nudge(vx * dt, vy * dt)
      const k = Math.exp(-dt / tau)
      vx *= k
      vy *= k
      draw()
      flingId = Math.hypot(vx, vy) > 0.03 ? requestAnimationFrame(step) : 0 // below this the slow default spin takes over
    })
  }

  const undo: (() => void)[] = []
  function listen<E extends Event>(
    target: EventTarget,
    type: string,
    fn: (e: E) => void,
    options?: AddEventListenerOptions,
  ) {
    target.addEventListener(type, fn as EventListener, options)
    undo.push(() => target.removeEventListener(type, fn as EventListener, options))
  }

  el.dataset.mode = mode
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    undo.push(() => observer.disconnect())
  }
  listen(window, 'resize', measure)

  if (opts.interactive !== false) {
    el.style.touchAction = 'none'
    el.style.cursor = 'grab'
    // drag turns the globe or pans the flat map, two fingers or the wheel zoom, a short press is a tap
    const pts: Record<number, { x: number; y: number }> = {}
    let drag: { x: number; y: number; t: number; last?: number } | null = null,
      moved = false,
      multi = false,
      pinch: { d: number; s: number; mx: number; my: number } | null = null
    const ids = () => Object.keys(pts).map(Number)
    const overlay = (e: Event) => (e.target as Element).closest('[data-map-ui]')
    const pinchNow = () => {
      const k = ids(),
        a = pts[k[0]!]!,
        b = pts[k[1]!]!,
        r = el.getBoundingClientRect()
      return {
        d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        px: (a.x + b.x) / 2 - r.left,
        py: (a.y + b.y) / 2 - r.top,
      }
    }
    listen<PointerEvent>(el, 'pointerdown', (e) => {
      if (overlay(e)) return
      halt()
      dragging = true
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        // the pointer is already gone
      }
      pts[e.pointerId] = { x: e.clientX, y: e.clientY }
      if (ids().length === 1) {
        drag = { x: e.clientX, y: e.clientY, t: Date.now() }
        moved = false
        multi = false
      } else if (ids().length === 2 && opts.zoom !== false) {
        multi = true
        const p = pinchNow()
        pinch = { d: p.d, s, mx: cx + (p.px - CX) / s, my: cy + (p.py - CY) / s }
      }
    })
    listen<PointerEvent>(el, 'pointermove', (e) => {
      const p = pts[e.pointerId]
      if (!p) return
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y
      p.x = e.clientX
      p.y = e.clientY
      if (ids().length >= 2 && pinch) {
        const n = pinchNow()
        s = Math.max(sMin(), Math.min(SMAX, (pinch.s * n.d) / pinch.d))
        if (mode === 'flat') {
          cx = pinch.mx - (n.px - CX) / s
          cy = pinch.my - (n.py - CY) / s
        }
        render()
      } else if (drag) {
        if (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) {
          p.x -= dx
          p.y -= dy
          return
        }
        moved = true
        const now = performance.now(),
          dt = Math.max(1, now - (drag.last || now - 16))
        drag.last = now
        vx = 0.6 * vx + (0.4 * dx) / dt
        vy = 0.6 * vy + (0.4 * dy) / dt
        nudge(dx, dy)
        draw()
      }
    })
    const lift = (e: PointerEvent) => {
      if (!pts[e.pointerId]) return
      delete pts[e.pointerId]
      if (ids().length === 0) {
        if (
          e.type === 'pointerup' &&
          drag &&
          !moved &&
          !multi &&
          Date.now() - drag.t < 700 &&
          opts.onTap
        ) {
          const r = el.getBoundingClientRect(),
            g = unproject(e.clientX - r.left, e.clientY - r.top)
          if (g) opts.onTap(g[0], g[1])
        }
        if (moved && !multi && drag && performance.now() - (drag.last || 0) < 80) fling()
        else {
          vx = vy = 0
        }
        drag = null
        pinch = null
        dragging = false
      } else {
        pinch = null
        moved = true
      }
    }
    listen(el, 'pointerup', lift)
    listen(el, 'pointercancel', lift)
    if (opts.zoom !== false)
      listen<WheelEvent>(
        el,
        'wheel',
        (e) => {
          if (overlay(e)) return
          e.preventDefault()
          cancelAnimationFrame(anim)
          const r = el.getBoundingClientRect()
          zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
        },
        { passive: false },
      )
  }
  function destroy() {
    destroyed = true
    halt()
    cancelAnimationFrame(spinId)
    undo.splice(0).forEach((off) => off())
    for (const node of [cv, pinG, pinA, pinA2]) node.remove()
  }
  measure()
  return {
    setMode,
    jump,
    animateTo,
    fit,
    zoomBy,
    reset,
    spin,
    render,
    measure,
    destroy,
    mode: () => mode,
    // the current scale against the whole-world fit: 1 fits, below 1 is zoomed out further
    zoom: () => s / sFit(),
    // where a place is on screen, in the box's own pixels; z < 0 is the far side of the globe
    place(lat: number, lon: number) {
      if (mode === 'flat') {
        const p = project(lat, lon)!
        return { x: p[0], y: p[1], z: 1 }
      }
      const u = G.vec(lat, lon)
      return {
        x: CX + GR * (m00 * u[0] + m01 * u[1]),
        y: CY - GR * (m10 * u[0] + m11 * u[1] + m12 * u[2]),
        z: m20 * u[0] + m21 * u[1] + m22 * u[2],
      }
    },
    speed: () => Math.hypot(vx, vy), // px per ms while dragging or flinging
    idle: () => !dragging && !flingId && Math.abs(lat0 - tilt) < 1.5, // back to the slow default spin
    setMarks(m: Partial<Marks>) {
      marks = { ...noMarks(), ...m }
      render()
    },
    // for automated play-throughs
    locate(lat: number, lon: number): [number, number] | null {
      const p = project(lat, lon),
        r = el.getBoundingClientRect()
      return p && [r.left + p[0], r.top + p[1]]
    },
  }
}
