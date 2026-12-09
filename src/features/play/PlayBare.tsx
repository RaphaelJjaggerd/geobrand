// A bare round for one entry: pin, lock, points. 2.5b builds the real play screen.
import { useEffect, useRef, useState } from 'react'

import { ensureGuest } from '~/features/account'
import type { MapOptions, MapView } from '~/shared/geo/view/map-view'
import { mapStyle } from '~/shared/geo/view/skin'
import { Button } from '~/shared/ui/Button'
import { Globe } from '~/shared/ui/Globe'

import { guess, nextEntry, startRound } from './functions'

type Shown = { playId: number; idx: number; name: string }

async function show(): Promise<Shown | null> {
  await ensureGuest()
  const { playId } = await startRound({
    data: {
      mode: 'daily',
      // the local date as YYYY-MM-DD
      date: new Intl.DateTimeFormat('en-CA').format(new Date()),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  })
  const entry = await nextEntry({ data: { playId } })
  return entry && { playId, idx: entry.idx, name: entry.name }
}

export function PlayBare() {
  const view = useRef<MapView | null>(null)
  const started = useRef(false)
  const [entry, setEntry] = useState<Shown | null>(null)
  const [pin, setPin] = useState<{ lat: number; lon: number } | null>(null)
  const [points, setPoints] = useState<number | null>(null)
  const [message, setMessage] = useState('')

  const fail = (error: unknown) => {
    console.error(error)
    setMessage('Something went wrong. Reload to try again.')
  }

  useEffect(() => {
    // once, even when React runs effects twice
    if (started.current) return
    started.current = true
    show()
      .then((next) => (next ? setEntry(next) : setMessage("You have played today's round.")))
      .catch(fail)
  }, [])

  const [options] = useState<MapOptions>(() => ({
    style: mapStyle,
    onTap: (lat, lon) => {
      setPin({ lat, lon })
      view.current?.setMarks({ guess: { lat, lon } })
    },
  }))

  const lock = () => {
    if (!entry || !pin) return
    const { playId, idx } = entry
    setPin(null)
    guess({ data: { playId, idx, ...pin } })
      .then((reveal) => setPoints(reveal.points))
      .catch(fail)
  }

  return (
    <main className="flex h-dvh flex-col gap-3 p-3">
      <h1 className="text-2xl font-extrabold" data-testid="entry-name">
        {entry?.name}
      </h1>
      <Globe className="flex-1" options={options} onReady={(map) => (view.current = map)} />
      {message && <p className="font-bold">{message}</p>}
      {points === null ? (
        <Button look="primary" disabled={!entry || !pin} onClick={lock}>
          Lock it in
        </Button>
      ) : (
        <output className="text-center text-2xl font-extrabold" data-testid="points">
          {points.toLocaleString('en-US')} points
        </output>
      )}
    </main>
  )
}
