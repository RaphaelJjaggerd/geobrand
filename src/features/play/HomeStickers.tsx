// The layer the home globe's stickers float in. It sits inside the Globe, in its pixels.
import { useEffect, useRef } from 'react'

import type { MapView } from '~/shared/geo/view/map-view'

import { homeStickers } from './functions'
import { runStickers } from './sticker-layer'

export function HomeStickers({ view }: { view: MapView | null }) {
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = layer.current
    // no stickers under reduced motion, as the globe itself stays still
    if (!view || !host || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let stop = () => {}
    let gone = false
    homeStickers()
      .then((set) => {
        if (!gone) stop = runStickers(view, host, set)
      })
      // a globe without stickers is still the home screen
      .catch(console.error)
    return () => {
      gone = true
      stop()
    }
  }, [view])

  return (
    <div
      ref={layer}
      data-testid="stickers"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[2]"
    />
  )
}
