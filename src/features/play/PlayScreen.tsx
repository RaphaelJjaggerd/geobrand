// The play screen for one entry (PRD §3.12): the map fills the window, the entry
// card and the dock float over it. 2.6 makes it a round of five.
import { useCallback, useEffect, useRef, useState } from 'react'

import { TIER } from '~/core/scoring'
import { ensureGuest } from '~/features/account'
import type { Feature, Geo } from '~/shared/geo/engine/geo'
import type { MapMode, MapOptions, MapView } from '~/shared/geo/view/map-view'
import { mapStyle } from '~/shared/geo/view/skin'
import { Button, IconButton } from '~/shared/ui/Button'
import { Globe } from '~/shared/ui/Globe'
import { MinusIcon, PlusIcon, WholeWorldIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'
import { TimerBar } from '~/shared/ui/TimerBar'

import { guess, nextEntry, startRound } from './functions'
import { RevealCard } from './RevealCard'
import { entryLine, revealText, scoredAnswer } from './reveal-text'

type Entry = NonNullable<Awaited<ReturnType<typeof nextEntry>>> & { playId: number }
type Pin = { lat: number; lon: number; under: Feature | null }
type Reveal = Awaited<ReturnType<typeof guess>> & { pin: Pin | null }

const LOW_SECONDS = 5

// the player's own date as YYYY-MM-DD
function localDate(d = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

async function show(): Promise<Entry | null> {
  await ensureGuest()
  const { playId } = await startRound({
    data: {
      mode: 'daily',
      date: localDate(),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  })
  const entry = await nextEntry({ data: { playId } })
  return entry && { playId, ...entry }
}

const pinLabel = (pin: Pin | null) => {
  if (!pin) return 'Tap the map to drop a pin'
  if (!pin.under) return 'Open sea. Tap land to pin.'
  const { r, c } = pin.under
  return r && r !== c ? `${r}, ${c}` : c
}

export function PlayScreen() {
  const root = useRef<HTMLElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const modes = useRef<HTMLDivElement>(null)
  const map = useRef<{ view: MapView; geo: Geo } | null>(null)
  // read by the map's tap and by the timer, which outlive a render
  const placed = useRef<Pin | null>(null)
  const open = useRef<Entry | null>(null)
  const started = useRef(false)

  const [ready, setReady] = useState(false)
  const [mode, setMode] = useState<MapMode>('globe')
  const [entry, setEntry] = useState<Entry | null>(null)
  const [pin, setPin] = useState<Pin | null>(null)
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [msLeft, setMsLeft] = useState(0)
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
      .then((next) => {
        if (!next) return setMessage("You have played today's round.")
        open.current = next
        setMsLeft(next.msLeft)
        setEntry(next)
      })
      .catch(fail)
  }, [])

  const [options] = useState<MapOptions>(() => ({
    style: mapStyle,
    zoomOut: 0.35,
    // the parts of the map the cards cover
    insets: () => {
      if (!root.current || !top.current || !dock.current || !modes.current) return {}
      const box = root.current.getBoundingClientRect()
      const covered = Math.min(
        dock.current.getBoundingClientRect().top,
        modes.current.getBoundingClientRect().top,
      )
      return {
        top: top.current.getBoundingClientRect().bottom - box.top + 10,
        bottom: box.bottom - covered + 10,
      }
    },
    onTap: (lat, lon) => {
      if (!open.current || !map.current) return
      const next = { lat, lon, under: map.current.geo.hit(lat, lon) }
      placed.current = next
      setPin(next)
      map.current.view.setMarks({ guess: next, guessF: next.under })
    },
  }))

  // sends the placed pin, or no pin when there is none; once per entry
  const lock = useCallback(() => {
    const current = open.current
    if (!current) return
    open.current = null
    const sent = placed.current
    const { playId, idx } = current
    guess({ data: { playId, idx, ...(sent && { lat: sent.lat, lon: sent.lon }) } })
      // a pin that arrived too late did not count
      .then((result) => setReveal({ ...result, pin: result.timedOut ? null : sent }))
      .catch(fail)
  }, [])

  // counts down from the server's time left, and locks at zero
  useEffect(() => {
    if (!entry || reveal) return
    const end = performance.now() + entry.msLeft
    const timer = setInterval(() => {
      const left = Math.max(0, end - performance.now())
      setMsLeft(left)
      if (left > 0) return
      clearInterval(timer)
      lock()
    }, 100)
    return () => clearInterval(timer)
  }, [entry, reveal, lock])

  // the map buttons sit on the dock, and the map fits between the cards
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      root.current?.style.setProperty('--dock-h', `${dock.current?.offsetHeight}px`)
      map.current?.view.measure()
    })
    observer.observe(dock.current!)
    observer.observe(top.current!)
    return () => observer.disconnect()
  }, [])

  // the whole world, fitted between the cards once the entry card is there
  useEffect(() => {
    if (!entry || !ready) return
    const frame = requestAnimationFrame(() => {
      map.current!.view.measure()
      map.current!.view.reset()
    })
    return () => cancelAnimationFrame(frame)
  }, [entry, ready])

  // the right place lights up, a line runs from the pin to it, and the map frames both
  useEffect(() => {
    if (!reveal || !ready) return
    const { view, geo } = map.current!
    const answer = scoredAnswer(reveal)
    const { pin: at } = reveal
    view.setMarks({
      guess: at,
      guessF: at && reveal.grade !== 'good' ? at.under : null,
      answers: reveal.answers,
      answerFs: [...geo.FR, ...geo.FC].filter((f) =>
        reveal.answers.some((a) => f.c === a.c && (!f.r || f.r === a.r)),
      ),
      line: at ? [at, answer] : null,
    })
    // after the reveal card has its final height
    const frame = requestAnimationFrame(() => {
      view.measure()
      if (at) view.fit(at, answer)
      else view.animateTo(answer.lat, answer.lon, 0.12, 600)
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal, ready])

  const switchTo = (next: MapMode) => {
    map.current?.view.setMode(next)
    setMode(next)
  }
  const seconds = Math.ceil(msLeft / 1000)

  return (
    <main ref={root} className="relative h-dvh overflow-hidden [--dock-h:150px]">
      <div className="absolute inset-0">
        <Globe
          className="h-full"
          options={options}
          onReady={(view, geo) => {
            map.current = { view, geo }
            setReady(true)
          }}
        />
      </div>

      {/* taps on the cards at the top go through to the map */}
      <div
        ref={top}
        className="pointer-events-none absolute inset-x-3 top-[calc(12px+env(safe-area-inset-top))] z-3 flex flex-col gap-2.5 web:inset-x-auto web:left-1/2 web:top-5 web:w-[min(460px,calc(100%-40px))] web:-translate-x-1/2"
      >
        {entry && (
          <Panel className="flex items-center gap-3 px-3.5 py-3">
            <span
              aria-hidden="true"
              className="flex size-13 flex-none items-center justify-center rounded-[14px] border-3 border-ink bg-sun text-xl font-extrabold"
            >
              {entry.initials}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <h1
                data-testid="entry-name"
                className="truncate text-[26px] font-extrabold leading-tight tracking-tight"
              >
                {entry.name}
              </h1>
              <span className="truncate text-sm">
                {entryLine(entry.kind, entry.label, entry.year)}
              </span>
            </span>
            <span className="whitespace-nowrap rounded-lg border-2 border-ink bg-mist px-1.5 py-0.5 text-xs font-bold">
              {TIER[entry.tier as keyof typeof TIER]}
            </span>
          </Panel>
        )}
        {entry && !reveal && (
          <TimerBar
            left={msLeft / 1000}
            total={entry.msTotal / 1000}
            low={seconds <= LOW_SECONDS}
          />
        )}
      </div>

      <div
        ref={modes}
        role="group"
        aria-label="Map view"
        className="absolute bottom-[calc(var(--dock-h)+22px+env(safe-area-inset-bottom))] left-3 z-3 flex overflow-hidden rounded-xl border-3 border-ink bg-paper shadow-small web:bottom-5 web:left-5"
      >
        {(['globe', 'flat'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => switchTo(m)}
            className="h-9.5 px-3.5 text-sm font-bold capitalize aria-pressed:bg-ink aria-pressed:text-lime"
          >
            {m}
          </button>
        ))}
      </div>

      <div className="absolute bottom-[calc(var(--dock-h)+22px+env(safe-area-inset-bottom))] right-3 z-3 flex gap-2 web:bottom-auto web:right-5 web:top-5 web:flex-col">
        <IconButton label="Zoom in" onClick={() => map.current?.view.zoomBy(1.6)}>
          <PlusIcon />
        </IconButton>
        <IconButton label="Zoom out" onClick={() => map.current?.view.zoomBy(1 / 1.6)}>
          <MinusIcon />
        </IconButton>
        <IconButton label="Show the whole world" onClick={() => map.current?.view.reset()}>
          <WholeWorldIcon />
        </IconButton>
      </div>

      <div
        ref={dock}
        className="absolute inset-x-2.5 bottom-[calc(12px+env(safe-area-inset-bottom))] z-4 rounded-[26px] border-3 border-ink bg-paper p-[18px] shadow-sheet web:inset-x-auto web:bottom-5 web:left-1/2 web:w-[min(460px,calc(100%-40px))] web:-translate-x-1/2"
      >
        {message ? (
          <p className="font-bold">{message}</p>
        ) : reveal && entry ? (
          <RevealCard
            grade={reveal.grade}
            points={reveal.points}
            text={revealText(entry.kind, reveal)}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <p className="font-bold">{pinLabel(pin)}</p>
            <Button look="primary" disabled={!entry || !pin} onClick={lock}>
              Lock it in
            </Button>
          </div>
        )}
      </div>
    </main>
  )
}
