// The map frame the play screens share (PRD §3.12): the globe fills the window, the top cards and
// the dock float over it, with the whole-world button between. The game is always on the globe;
// pinch, wheel and double tap zoom it. A screen gives the cards and reads the map through `map`.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

import type { Feature, Geo } from '~/shared/geo/engine/geo'
import type { MapOptions, MapView } from '~/shared/geo/view/map-view'
import { mapStyle } from '~/shared/geo/view/skin'
import { IconButton } from '~/shared/ui/Button'
import { Globe } from '~/shared/ui/Globe'
import { WholeWorldIcon } from '~/shared/ui/icons'

export type Pin = { lat: number; lon: number; under: Feature | null }
export type MapRef = { view: MapView; geo: Geo }

/** What the dock says of the placed pin. */
export const pinLabel = (pin: Pin | null) => {
  if (!pin) return 'Tap the map to drop a pin'
  if (!pin.under) return 'Open sea. Tap land to pin.'
  const { r, c } = pin.under
  return r && r !== c ? `${r}, ${c}` : c
}

// written once: the centred column of the web layout, which on a wide screen moves to the left
// so the globe has the full height beside it; and the line above the dock
const WEB_COLUMN =
  'web:inset-x-auto web:left-1/2 web:w-[min(460px,calc(100%-40px))] web:-translate-x-1/2 wide:left-6 wide:w-[420px] wide:translate-x-0'
const ABOVE_DOCK = 'bottom-[calc(var(--dock-h)+22px+env(safe-area-inset-bottom))]'

export function MapShell({
  map,
  onReady,
  canPin,
  onPin,
  fitWhen,
  fitKey,
  top,
  dock,
  children,
}: {
  /** Set to the view and geo once the map is up. */
  map: RefObject<MapRef | null>
  onReady: () => void
  /** Whether a tap drops a pin now; asked at the tap. */
  canPin: () => boolean
  /** A pin was dropped: the shell has drawn it, the screen keeps it. */
  onPin: (pin: Pin) => void
  /** The whole world is fitted between the cards when this turns true or `fitKey` changes. */
  fitWhen: boolean
  fitKey?: unknown
  /** Floats at the top; taps on it go through to the map except where a child takes them. */
  top: ReactNode
  /** The card at the bottom. */
  dock: ReactNode
  /** Sheets and toasts, drawn over the frame. */
  children?: ReactNode
}) {
  const root = useRef<HTMLElement>(null)
  const topBox = useRef<HTMLDivElement>(null)
  const dockBox = useRef<HTMLDivElement>(null)
  const tools = useRef<HTMLDivElement>(null)
  // the map's tap outlives a render, and must reach the screen's latest handlers
  const tapped = useRef({ canPin, onPin })
  tapped.current = { canPin, onPin }
  const [ready, setReady] = useState(false)

  const [options] = useState<MapOptions>(() => ({
    style: mapStyle,
    zoomOut: 0.35,
    // the parts of the map the cards cover
    insets: () => {
      if (!root.current || !topBox.current || !dockBox.current || !tools.current) return {}
      const box = root.current.getBoundingClientRect()
      // the whole-world button covers the map only where it sits above the dock (the phone)
      const button = tools.current.getBoundingClientRect()
      const dock = dockBox.current.getBoundingClientRect()
      // the cards in a column at the left (a wide screen): the globe takes the rest of the width
      if (dock.right < box.left + box.width * 0.45) return { left: dock.right - box.left + 10 }
      const covered = Math.min(
        dock.top,
        button.top > box.top + box.height / 2 ? button.top : Infinity,
      )
      return {
        top: topBox.current.getBoundingClientRect().bottom - box.top + 10,
        bottom: box.bottom - covered + 10,
      }
    },
    onTap: (lat, lon) => {
      const { canPin, onPin } = tapped.current
      if (!map.current || !canPin()) return
      const next = { lat, lon, under: map.current.geo.hit(lat, lon) }
      map.current.view.setMarks({ guess: next, guessF: next.under })
      onPin(next)
    },
  }))

  // the map buttons sit on the dock, and the map fits between the cards
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      root.current?.style.setProperty('--dock-h', `${dockBox.current?.offsetHeight}px`)
      map.current?.view.measure()
    })
    observer.observe(dockBox.current!)
    observer.observe(topBox.current!)
    return () => observer.disconnect()
  }, [map])

  // the whole world, fitted between the cards once the card is there
  useEffect(() => {
    if (!fitWhen || !ready) return
    const frame = requestAnimationFrame(() => {
      map.current!.view.measure()
      map.current!.view.reset()
    })
    return () => cancelAnimationFrame(frame)
  }, [fitWhen, fitKey, ready, map])

  return (
    <main ref={root} className="relative h-dvh overflow-hidden [--dock-h:150px]">
      <div className="absolute inset-0">
        <Globe
          className="h-full"
          options={options}
          onReady={(view, geo) => {
            map.current = { view, geo }
            setReady(true)
            onReady()
          }}
        />
      </div>

      {/* taps on the cards at the top go through to the map */}
      <div
        ref={topBox}
        className={`pointer-events-none absolute inset-x-3 top-[calc(12px+env(safe-area-inset-top))] z-3 flex flex-col gap-2.5 web:top-5 ${WEB_COLUMN}`}
      >
        {top}
      </div>

      <div
        ref={tools}
        className={`absolute ${ABOVE_DOCK} right-3 z-3 flex gap-2 web:bottom-auto web:right-5 web:top-5 web:flex-col`}
      >
        <IconButton label="Show the whole world" onClick={() => map.current?.view.reset()}>
          <WholeWorldIcon />
        </IconButton>
      </div>

      <div
        ref={dockBox}
        className={`absolute inset-x-2.5 bottom-[calc(12px+env(safe-area-inset-bottom))] z-4 rounded-[26px] border-3 border-ink bg-paper p-[18px] shadow-sheet web:bottom-5 ${WEB_COLUMN}`}
      >
        {dock}
      </div>
      {children}
    </main>
  )
}
