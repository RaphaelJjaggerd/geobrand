// Mounts the geo view in an effect and disposes of it on unmount.
import { useEffect, useRef } from 'react'

import type { Geo } from '~/shared/geo/engine/geo'
import { fetchGeo } from '~/shared/geo/engine/load-url'
import type { MapOptions, MapView } from '~/shared/geo/view/map-view'

import './globe.css'

// one download of the map per page, tried again if it failed
let loading: Promise<Geo> | null = null
const loadMap = () =>
  (loading ??= fetchGeo().catch((error: unknown) => {
    loading = null
    throw error
  }))

type Props = {
  // read once, when the map is created
  options: MapOptions
  onReady?: (view: MapView) => void
  className?: string
}

export function Globe({ options, onReady, className = '' }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const first = useRef({ options, onReady })

  useEffect(() => {
    let view: MapView | null = null
    let gone = false
    // the view is loaded here so that a server render never runs it (PRD §3.1)
    Promise.all([loadMap(), import('~/shared/geo/view/map-view')])
      .then(([geo, { createMap }]) => {
        if (gone || !box.current) return
        view = createMap(box.current, geo, first.current.options)
        first.current.onReady?.(view)
      })
      .catch((error: unknown) => console.error(error))
    return () => {
      gone = true
      view?.destroy()
    }
  }, [])

  return <div ref={box} className={`globe ${className}`} />
}
