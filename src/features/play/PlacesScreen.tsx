// Places practice (PRD §3.4, §3.12): pin a country, two regions and two cities. The browser picks
// the five and scores them with core; the server counts the round and keeps the total.
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { pickPlaces, placesTotal, scorePlace, type Place, type PlaceKind } from '~/core/places'
import { grade, type Score } from '~/core/scoring'
import { ensureGuest } from '~/features/account'
import type { Feature, Geo } from '~/shared/geo/engine/geo'
import type { MapMode, MapOptions, MapView } from '~/shared/geo/view/map-view'
import { mapStyle } from '~/shared/geo/view/skin'
import { Button, IconButton } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Globe } from '~/shared/ui/Globe'
import { MinusIcon, PlusIcon, WholeWorldIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'
import { Pips, type Pip } from '~/shared/ui/Pips'
import { Sheet } from '~/shared/ui/Sheet'
import { TimerBar } from '~/shared/ui/TimerBar'

import { finishPlaces, placesPlus, placesSet, startRound, timerSeconds } from './functions'
import { PRACTICE_LIMIT } from './inputs'
import { localDate, localZone } from './local-date'
import { RevealCard } from './RevealCard'
import { Results, type RoundResult } from './Results'

type Pin = { lat: number; lon: number; under: Feature | null }
type Done = { place: Place; score: Score; pin: Pin | null; hinted: boolean }

const LOW_SECONDS = 5
const ROUND = 5

const WEB_COLUMN =
  'web:inset-x-auto web:left-1/2 web:w-[min(460px,calc(100%-40px))] web:-translate-x-1/2'
const ABOVE_DOCK = 'bottom-[calc(var(--dock-h)+22px+env(safe-area-inset-bottom))]'

const CARD_TAG: Record<PlaceKind, string> = { country: 'Country', region: 'Region', city: 'City' }
const CARD_LINE: Record<PlaceKind, string> = {
  country: 'Pin this country',
  region: 'Pin this region',
  city: 'Pin this city',
}

const distinct = (place: Place) =>
  place.answers.map((a) => a.c).filter((c, i, all) => all.indexOf(c) === i)

const pinLabel = (pin: Pin | null) => {
  if (!pin) return 'Tap the map to drop a pin'
  if (!pin.under) return 'Open sea. Tap land to pin.'
  const { r, c } = pin.under
  return r && r !== c ? `${r}, ${c}` : c
}

/** What the reveal says of one place. */
function revealText({ place, score, pin }: Done) {
  const answer = place.answers[score.ai]!
  const whole = place.kind !== 'city'
  const status = !pin
    ? 'Out of time'
    : score.region
      ? whole
        ? 'Got it!'
        : score.km! <= 25
          ? 'Spot on!'
          : 'Right region!'
      : score.country
        ? 'Right country'
        : 'Wrong country'
  const from = { country: 'The country shaded', region: 'A region of', city: 'A city in' }[
    place.kind
  ]
  const where = answer.r && answer.r !== answer.city ? `${answer.r}, ${answer.c}` : answer.c
  const name =
    place.kind === 'country'
      ? place.name
      : place.kind === 'region'
        ? distinct(place).join(' or ')
        : where
  const away =
    score.km === null
      ? 'No pin'
      : whole && score.region
        ? 'Inside'
        : score.km < 1
          ? 'Under 1 km away'
          : `${Math.round(score.km).toLocaleString('en-US')} km away`
  return { status, from, place: name, region: '', away }
}

// the Results screen's shape for a round that has no entries
function resultOf(done: Done[]): RoundResult {
  return {
    roundNumber: null,
    total: placesTotal(done.map((d) => d.score.pts)),
    finished: true,
    betterThan: null,
    guesses: done.map((d, idx) => ({
      idx,
      name: d.place.name,
      answers: d.place.answers,
      points: d.score.pts,
      grade: grade(d.score),
      km: d.score.km,
      matched: null,
      hinted: d.hinted,
      timedOut: !d.pin,
    })),
  }
}

export function PlacesScreen() {
  const root = useRef<HTMLElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const modes = useRef<HTMLDivElement>(null)
  const map = useRef<{ view: MapView; geo: Geo } | null>(null)
  // read by the map's tap and by the timer, which outlive a render
  const placed = useRef<Pin | null>(null)
  const open = useRef(false)
  const hintedRef = useRef<string[] | null>(null)
  const plus = useRef(false)
  const started = useRef(false)
  const round = useRef<{ playId: number; places: Place[]; ms: number } | null>(null)

  const [ready, setReady] = useState(false)
  const [mode, setMode] = useState<MapMode>('globe')
  const [idx, setIdx] = useState(0)
  const [place, setPlace] = useState<Place | null>(null)
  const [pin, setPin] = useState<Pin | null>(null)
  const [reveal, setReveal] = useState<Done | null>(null)
  const [msLeft, setMsLeft] = useState(0)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState<Done[]>([])
  const [result, setResult] = useState<RoundResult | null>(null)
  // the round's one free hint, and the countries it named for this card
  const [hintSpent, setHintSpent] = useState(false)
  const [hinted, setHinted] = useState<string[] | null>(null)
  const [outOfHints, setOutOfHints] = useState(false)
  const navigate = useNavigate()
  const back = () => void navigate({ to: '/' })

  const fail = (error: unknown) => {
    console.error(error)
    setMessage(
      error instanceof Error && error.message === PRACTICE_LIMIT
        ? 'No free practice rounds left today.'
        : 'Something went wrong. Reload to try again.',
    )
  }

  const show = (places: Place[], at: number, ms: number) => {
    placed.current = null
    open.current = true
    setPin(null)
    hintedRef.current = null
    setHinted(null)
    setReveal(null)
    setMsLeft(ms)
    setIdx(at)
    setPlace(places[at]!)
    map.current?.view.setMarks({})
  }

  useEffect(() => {
    // once, even when React runs effects twice
    if (started.current) return
    started.current = true
    ;(async () => {
      await ensureGuest()
      const { playId } = await startRound({
        data: { mode: 'places', today: localDate(), tz: localZone() },
      })
      const [set, seconds, hasPlus] = await Promise.all([placesSet(), timerSeconds(), placesPlus()])
      plus.current = hasPlus
      const places = pickPlaces(set, Math.random)
      round.current = { playId, places, ms: seconds * 1000 }
      show(places, 0, seconds * 1000)
    })().catch(fail)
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

  // scores the placed pin, or no pin when there is none; once per card
  const lock = useCallback(() => {
    if (!open.current || !round.current || !map.current) return
    open.current = false
    const current = round.current.places[idx]!
    const sent = placed.current
    // read from a ref: a lock that changed with the hint would restart the card's timer (D17)
    const spent = hintedRef.current !== null
    const score = scorePlace(current, sent, spent, map.current.geo)
    const one = { place: current, score, pin: sent, hinted: spent && current.kind !== 'country' }
    setDone((before) => [...before, one])
    setReveal(one)
  }, [idx])

  // counts down, and locks at zero
  useEffect(() => {
    if (!place || reveal || !round.current) return
    const end = performance.now() + round.current.ms
    const timer = setInterval(() => {
      const left = Math.max(0, end - performance.now())
      setMsLeft(left)
      if (left > 0) return
      clearInterval(timer)
      lock()
    }, 100)
    return () => clearInterval(timer)
  }, [place, reveal, lock])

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

  // the whole world, fitted between the cards once the card is there
  useEffect(() => {
    if (!place || !ready) return
    const frame = requestAnimationFrame(() => {
      map.current!.view.measure()
      map.current!.view.reset()
    })
    return () => cancelAnimationFrame(frame)
  }, [place, ready])

  // the right place lights up, and a line runs from the pin to a city
  useEffect(() => {
    if (!reveal || !ready) return
    const { view, geo } = map.current!
    const { place: shown, score, pin: at } = reveal
    const answer = shown.answers[score.ai]!
    view.setMarks({
      guess: at,
      guessF: at && !score.region ? at.under : null,
      answers: shown.kind === 'city' ? shown.answers : [],
      answerFs: [...geo.FR, ...geo.FC].filter((f) =>
        shown.answers.some((a) => f.c === a.c && (shown.kind === 'country' || f.r === a.r || !f.r)),
      ),
      line: at && !(shown.kind !== 'city' && score.region) ? [at, answer] : null,
    })
    // after the reveal card has its final height
    const frame = requestAnimationFrame(() => {
      view.measure()
      if (at && shown.kind === 'city') view.fit(at, answer)
      else if (shown.kind === 'country') view.jump(answer.c)
      else view.animateTo(answer.lat, answer.lon, 0.12, 600)
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal, ready])

  const next = () => {
    const current = round.current
    if (!current || !reveal) return
    if (idx < Math.min(ROUND, current.places.length) - 1)
      return show(current.places, idx + 1, current.ms)
    const all = resultOf(done)
    finishPlaces({ data: { playId: current.playId, total: all.total } })
      .then(() => setResult(all))
      .catch(fail)
  }

  // the free hint: the country of the place, once a round (Plus: any number), never on a country card
  const takeHint = () => {
    if (!place) return
    if (hintSpent && !plus.current) return setOutOfHints(true)
    const countries = distinct(place)
    setHintSpent(true)
    hintedRef.current = countries
    setHinted(countries)
    map.current?.view.jump(countries[0]!)
  }

  const switchTo = (to: MapMode) => {
    map.current?.view.setMode(to)
    setMode(to)
  }
  const seconds = Math.ceil(msLeft / 1000)
  const length = round.current ? Math.min(ROUND, round.current.places.length) : ROUND
  const pips: Pip[] = Array.from(
    { length },
    (_, i) => (done[i] ? grade(done[i].score) : i === idx ? 'now' : 'todo') as Pip,
  )
  const total = placesTotal(done.map((d) => d.score.pts))
  const canHint = !!place && place.kind !== 'country'

  if (result) return <Results result={result} onHome={back} />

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
        className={`pointer-events-none absolute inset-x-3 top-[calc(12px+env(safe-area-inset-top))] z-3 flex flex-col gap-2.5 web:top-5 ${WEB_COLUMN}`}
      >
        {place && (
          <div className="pointer-events-auto flex items-center justify-between gap-2">
            <Button className="h-9 px-3 text-sm font-bold" onClick={back}>
              Leave
            </Button>
            <Pips pips={pips} />
            <Chip tone="sun">
              <span data-testid="score-chip">{total.toLocaleString('en-US')}</span>
            </Chip>
          </div>
        )}
        {place && (
          <Panel className="flex items-center gap-3 px-3.5 py-3">
            <span
              aria-hidden="true"
              className="flex size-13 flex-none items-center justify-center rounded-[14px] border-3 border-ink bg-sun text-xl font-extrabold"
            >
              {place.initials}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <h1
                data-testid="entry-name"
                className="truncate text-[26px] font-extrabold leading-tight tracking-tight"
              >
                {place.name}
              </h1>
              <span className="truncate text-sm">{CARD_LINE[place.kind]}</span>
            </span>
            <span className="whitespace-nowrap rounded-lg border-2 border-ink bg-mist px-1.5 py-0.5 text-xs font-bold">
              {CARD_TAG[place.kind]}
            </span>
          </Panel>
        )}
        {place && !reveal && (
          <TimerBar
            left={msLeft / 1000}
            total={(round.current?.ms ?? 0) / 1000}
            low={seconds <= LOW_SECONDS}
          />
        )}
      </div>

      <div
        ref={modes}
        role="group"
        aria-label="Map view"
        className={`absolute ${ABOVE_DOCK} left-3 z-3 flex overflow-hidden rounded-xl border-3 border-ink bg-paper shadow-small web:bottom-5 web:left-5`}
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

      <div
        className={`absolute ${ABOVE_DOCK} right-3 z-3 flex gap-2 web:bottom-auto web:right-5 web:top-5 web:flex-col`}
      >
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
        className={`absolute inset-x-2.5 bottom-[calc(12px+env(safe-area-inset-bottom))] z-4 rounded-[26px] border-3 border-ink bg-paper p-[18px] shadow-sheet web:bottom-5 ${WEB_COLUMN}`}
      >
        {message ? (
          <div className="flex flex-col gap-3">
            <p className="font-bold">{message}</p>
            <Button onClick={back}>Back</Button>
          </div>
        ) : reveal ? (
          <div className="flex flex-col gap-3">
            <RevealCard
              grade={grade(reveal.score)}
              points={reveal.score.pts}
              text={revealText(reveal)}
              crowd={null}
            />
            <Button look="primary" onClick={next}>
              {idx >= length - 1 ? 'See results' : 'Next'}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="font-bold">{pinLabel(pin)}</p>
            {hinted && (
              <p data-testid="hint" className="font-bold">
                Hint: {hinted.join(' or ')}. This place scores at most 500.
              </p>
            )}
            <div className="flex gap-2.5">
              {canHint && (
                <Button disabled={hinted !== null} onClick={takeHint}>
                  Hint
                </Button>
              )}
              <Button className="flex-1" look="primary" disabled={!place || !pin} onClick={lock}>
                Lock it in
              </Button>
            </div>
          </div>
        )}
      </div>
      <Sheet open={outOfHints} title="Out of free hints" onClose={() => setOutOfHints(false)}>
        <p>You get one free hint a round. Plus gives you as many as you like.</p>
        {/* the Plus screen arrives with 5.4 */}
        <Button look="primary" onClick={() => setOutOfHints(false)}>
          Go Plus
        </Button>
        <Button onClick={() => setOutOfHints(false)}>Not now</Button>
      </Sheet>
    </main>
  )
}
