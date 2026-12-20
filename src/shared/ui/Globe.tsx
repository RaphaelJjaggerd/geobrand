// Mounts the geo view in an effect and disposes of it on unmount.
import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { Geo } from '~/shared/geo/engine/geo'
import { fetchOutlines } from '~/shared/geo/engine/load-url'
import type { MapOptions, MapView } from '~/shared/geo/view/map-view'

import { Button } from './Button'
import './globe.css'

// one download of the map per page, tried again if it failed: the outlines first, then the regions
type Loaded = Awaited<ReturnType<typeof fetchOutlines>>
let loading: Promise<Loaded> | null = null
const loadMap = () =>
  (loading ??= fetchOutlines()
    .then((loaded) => {
      // regions that did not load are asked for again by the next mount
      loaded.regions.catch(() => (loading = null))
      return loaded
    })
    .catch((error: unknown) => {
      loading = null
      throw error
    }))

type Props = {
  // read once, when the map is created
  options: MapOptions
  // draw as soon as the outlines are in, without waiting for the regions (the far globe needs none)
  quick?: boolean
  onReady?: (view: MapView, geo: Geo) => void
  // the map could not be loaded or drawn
  onFailed?: () => void
  className?: string
  // drawn over the map, in its pixels
  children?: ReactNode
}

export function Globe({ options, quick, onReady, onFailed, className = '', children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const first = useRef({ options, quick, onReady, onFailed })
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let view: MapView | null = null
    let gone = false
    // the view is loaded here so that a server render never runs it (PRD §3.1)
    Promise.all([loadMap(), import('~/shared/geo/view/map-view')])
      .then(async ([{ geo, regions }, { createMap }]) => {
        // a quick globe draws now; the regions join the same geo when they arrive
        if (!first.current.quick) await regions
        if (gone || !box.current) return
        view = createMap(box.current, geo, first.current.options)
        first.current.onReady?.(view, geo)
      })
      .catch((error: unknown) => {
        console.error(error)
        if (!gone) {
          setFailed(true)
          first.current.onFailed?.()
        }
      })
    return () => {
      gone = true
      view?.destroy()
    }
  }, [attempt])

  const retry = () => {
    setFailed(false)
    setAttempt((n) => n + 1)
  }

  return (
    <div ref={box} className={`globe ${className}`}>
      {children}
      {failed && (
        <div className="flex h-full flex-col items-center justify-center gap-2.5 font-bold">
          <p>The map did not load.</p>
          <Button look="small" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  )
}
