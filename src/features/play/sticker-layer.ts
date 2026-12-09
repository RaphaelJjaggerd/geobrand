// Draws the sticker model (sticker-model.ts) as name tags inside the globe's box.
import type { MapView } from '~/shared/geo/view/map-view'

import { advance, start, type Sticker, type Tag } from './sticker-model'

export type { Sticker }

const LEAVE_MS = 260
const TONES = ['bg-paper', 'bg-pink', 'bg-sun', 'bg-lime']
const TAG =
  'absolute bottom-1 left-0 animate-tag-in whitespace-nowrap rounded-[10px] border-3 border-ink px-2.5 py-[3px] text-sm font-bold shadow-small [transform:translateX(-50%)_rotate(var(--tilt))]'
// the dot the tag stands on
const DOT = 'absolute -bottom-[9px] left-1/2 -ml-1 size-2 rounded-full bg-ink'

function draw(host: HTMLElement, tag: Tag) {
  const outer = document.createElement('span')
  outer.className = 'absolute top-0 left-0 will-change-transform'
  outer.dataset.testid = 'sticker'
  const body = document.createElement('span')
  body.className = `${TAG} ${TONES[Math.floor(Math.random() * TONES.length)]}`
  body.style.setProperty('--tilt', `${(Math.random() * 14 - 7).toFixed(1)}deg`)
  body.textContent = `${tag.sticker.name}?`
  const dot = document.createElement('span')
  dot.className = DOT
  body.appendChild(dot)
  outer.appendChild(body)
  host.appendChild(outer)
  return outer
}

/** Runs the stickers in `host` until the returned function is called. An empty set does nothing. */
export function runStickers(view: MapView, host: HTMLElement, set: Sticker[]) {
  if (!set.length) return () => {}
  let model = start()
  const shown = new Map<number, HTMLElement>()
  const leaving = new Set<number>()
  let frame = 0

  const tick = (now: number) => {
    const next = advance(model, set, {
      now,
      speed: view.speed(),
      idle: view.idle(),
      visible: document.visibilityState === 'visible',
      width: host.clientWidth,
      place: (sticker) => view.place(sticker.lat, sticker.lon),
      random: Math.random,
    })
    model = next.model

    for (const tag of next.removed) {
      const el = shown.get(tag.id)
      shown.delete(tag.id)
      if (!el) continue
      const body = el.firstElementChild!
      body.classList.remove('animate-tag-in')
      body.classList.add('animate-tag-out')
      const timer = window.setTimeout(() => {
        leaving.delete(timer)
        el.remove()
      }, LEAVE_MS)
      leaving.add(timer)
    }
    for (const tag of model.tags) {
      const el = shown.get(tag.id) ?? draw(host, tag)
      shown.set(tag.id, el)
      el.style.transform = `translate(${tag.x.toFixed(1)}px,${tag.y.toFixed(1)}px)`
      el.style.opacity = tag.fade.toFixed(2)
    }
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)

  return () => {
    cancelAnimationFrame(frame)
    leaving.forEach((timer) => clearTimeout(timer))
    host.replaceChildren()
  }
}
