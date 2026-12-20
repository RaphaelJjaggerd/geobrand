// Development page for the globe: the end-to-end checks drive it.
import { useRef, useState } from 'react'

import type { Geo } from '~/shared/geo/engine/geo'
import type { MapMode, MapOptions, MapView } from '~/shared/geo/view/map-view'
import { mapStyle } from '~/shared/geo/view/skin'
import { Globe } from '~/shared/ui/Globe'

declare global {
  interface Window {
    // test hook for the end-to-end checks
    __globe?: MapView
    __geo?: Geo
  }
}

export function GlobeDemo() {
  const view = useRef<MapView | null>(null)
  const [mode, setMode] = useState<MapMode>('globe')
  const [ready, setReady] = useState(false)
  const [tapped, setTapped] = useState('')

  const [options] = useState<MapOptions>(() => ({
    style: mapStyle,
    zoomOut: 0.35,
    onTap: (lat, lon) => {
      setTapped(`${lat.toFixed(3)}, ${lon.toFixed(3)}`)
      view.current?.setMarks({ guess: { lat, lon } })
    },
  }))

  const onReady = (map: MapView, geo: Geo) => {
    view.current = map
    window.__globe = map
    window.__geo = geo
    setReady(true)
  }

  const show = (next: MapMode) => {
    view.current?.setMode(next)
    setMode(next)
  }

  const button = 'min-w-11 rounded-lg border-2 border-black bg-white px-3 py-2 font-bold'

  return (
    <main className="flex h-dvh flex-col" style={{ background: mapStyle.sea }}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        {(['globe', 'flat'] as const).map((m) => (
          <button
            key={m}
            type="button"
            className={`${button} aria-pressed:bg-black aria-pressed:text-white`}
            aria-pressed={mode === m}
            disabled={!ready}
            onClick={() => show(m)}
          >
            {m === 'globe' ? 'Globe' : 'Flat'}
          </button>
        ))}
        <button
          type="button"
          className={button}
          aria-label="Zoom in"
          disabled={!ready}
          onClick={() => view.current?.zoomBy(1.6)}
        >
          +
        </button>
        <button
          type="button"
          className={button}
          aria-label="Zoom out"
          disabled={!ready}
          onClick={() => view.current?.zoomBy(1 / 1.6)}
        >
          −
        </button>
        <button
          type="button"
          className={button}
          disabled={!ready}
          onClick={() => view.current?.reset()}
        >
          Reset
        </button>
        <output className="font-bold text-white" data-testid="tapped">
          {tapped}
        </output>
      </div>
      <Globe className="flex-1" options={options} onReady={onReady} />
    </main>
  )
}
