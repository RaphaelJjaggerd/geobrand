// Places practice (PRD §3.4, §3.12): pin a country, two regions and two cities. The browser picks
// the five and scores them with core; the server counts the round and keeps the total.
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { pickPlaces, placesTotal, scorePlace, type Place, type PlaceKind } from '~/core/places'
import { grade, type Score } from '~/core/scoring'
import { ensureGuest } from '~/features/account'
import { Button } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Panel } from '~/shared/ui/Panel'
import { Pips, type Pip } from '~/shared/ui/Pips'
import { Sheet } from '~/shared/ui/Sheet'
import { TimerBar } from '~/shared/ui/TimerBar'

import { finishPlaces, placesPlus, placesSet, startRound, timerSeconds } from './functions'
import { PRACTICE_LIMIT } from './inputs'
import { localDate, localZone } from './local-date'
import { LOW_SECONDS, MapShell, pinLabel, type MapRef, type Pin } from './MapShell'
import { RevealCard } from './RevealCard'
import { Results, type RoundResult } from './Results'

type Done = { place: Place; score: Score; pin: Pin | null; hinted: boolean }

const ROUND = 5

const CARD_TAG: Record<PlaceKind, string> = { country: 'Country', region: 'Region', city: 'City' }
const CARD_LINE: Record<PlaceKind, string> = {
  country: 'Pin this country',
  region: 'Pin this region',
  city: 'Pin this city',
}

const distinct = (place: Place) =>
  place.answers.map((a) => a.c).filter((c, i, all) => all.indexOf(c) === i)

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
  const map = useRef<MapRef | null>(null)
  // read by the map's tap and by the timer, which outlive a render
  const placed = useRef<Pin | null>(null)
  const open = useRef(false)
  const hintedRef = useRef<string[] | null>(null)
  const plus = useRef(false)
  const started = useRef(false)
  const round = useRef<{ playId: number; places: Place[]; ms: number } | null>(null)

  const [ready, setReady] = useState(false)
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
    // the free rounds are used: Plus is the way on
    if (error instanceof Error && error.message === PRACTICE_LIMIT)
      return void navigate({ to: '/plus', replace: true })
    console.error(error)
    setMessage('Something went wrong. Reload to try again.')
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

  const tap = (lat: number, lon: number) => {
    if (!open.current || !map.current) return
    const next = { lat, lon, under: map.current.geo.hit(lat, lon) }
    placed.current = next
    setPin(next)
    map.current.view.setMarks({ guess: next, guessF: next.under })
  }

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
    <MapShell
      map={map}
      onReady={() => setReady(true)}
      onTap={tap}
      top={
        <>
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
        </>
      }
      dock={
        <>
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
        </>
      }
    >
      <Sheet open={outOfHints} title="Out of free hints" onClose={() => setOutOfHints(false)}>
        <p>You get one free hint a round. Plus gives you as many as you like.</p>
        <Button look="primary" onClick={() => void navigate({ to: '/plus' })}>
          Go Plus
        </Button>
        <Button onClick={() => setOutOfHints(false)}>Not now</Button>
      </Sheet>
    </MapShell>
  )
}
