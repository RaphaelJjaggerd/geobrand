// The home globe's stickers: brand names pop up where each brand is from while the globe
// turns, scatter when it is spun hard, and come back once it has settled.
import type { MapView } from '~/shared/geo/view/map-view'

export type Sticker = { name: string; lat: number; lon: number }

const MAX = 6
const EVERY = 500
const TONES = ['', 'pink', 'sun', 'lime']

type Live = { sticker: Sticker; el: HTMLElement; born: number; life: number; x: number; y: number }

/** Runs the stickers in `host` until the returned function is called. An empty set does nothing. */
export function runStickers(view: MapView, host: HTMLElement, set: Sticker[]) {
  if (!set.length) return () => {}
  let live: Live[] = []
  let scattered = false
  let last = 0
  let frameId = 0
  const removals = new Set<number>()

  function pop(now: number) {
    // a few tries: on the near side, on the right (the globe turns right to left), apart from the others
    for (let k = 0; k < 24; k++) {
      const sticker = set[Math.floor(Math.random() * set.length)]!
      const p = view.place(sticker.lat, sticker.lon)
      const w = host.clientWidth
      if (p.z < 0.3 || p.x < w * 0.15 || p.x > w * 0.92) continue
      if (
        live.some(
          (x) => x.sticker === sticker || (Math.abs(x.x - p.x) < 100 && Math.abs(x.y - p.y) < 34),
        )
      )
        continue
      const el = document.createElement('span')
      const inner = document.createElement('span')
      el.className = 'chip-pop'
      el.dataset.testid = 'sticker'
      inner.className = `sticker ${TONES[Math.floor(Math.random() * TONES.length)]}`
      inner.style.setProperty('--tilt', `${(Math.random() * 14 - 7).toFixed(1)}deg`)
      inner.textContent = `${sticker.name}?`
      el.appendChild(inner)
      host.appendChild(el)
      live.push({ sticker, el, born: now, life: 3000 + Math.random() * 1800, x: p.x, y: p.y })
      return
    }
  }

  function drop(x: Live) {
    x.el.classList.add('out')
    const id = window.setTimeout(() => {
      removals.delete(id)
      x.el.remove()
    }, 260)
    removals.add(id)
  }

  function frame(now: number) {
    if (!scattered && view.speed() > 0.45) {
      scattered = true // a hard spin scatters them
      live.forEach(drop)
      live = []
    }
    if (scattered && view.idle()) {
      scattered = false // back once spin and tilt have settled
      last = now
    }
    if (
      !scattered &&
      live.length < MAX &&
      now - last > EVERY &&
      document.visibilityState === 'visible'
    ) {
      pop(now)
      last = now
    }
    live = live.filter((x) => {
      const p = view.place(x.sticker.lat, x.sticker.lon)
      if (now - x.born > x.life || p.z < 0.15) {
        drop(x)
        return false
      }
      x.x = p.x
      x.y = p.y
      x.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`
      x.el.style.opacity = Math.min(1, (p.z - 0.15) * 4).toFixed(2)
      return true
    })
    frameId = requestAnimationFrame(frame)
  }
  frameId = requestAnimationFrame(frame)

  return () => {
    cancelAnimationFrame(frameId)
    removals.forEach((id) => clearTimeout(id))
    host.replaceChildren()
  }
}
