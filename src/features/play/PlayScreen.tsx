// The play screen for one entry (PRD §3.12): the map fills the window, the entry
// card and the dock float over it. A round is five of them; the last ends on the results.
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { TIER, type Grade } from '~/core/scoring'
import { ensureGuest } from '~/features/account'
import { ReportSheet } from '~/features/report'
import type { Feature, Geo } from '~/shared/geo/engine/geo'
import type { MapMode, MapOptions, MapView } from '~/shared/geo/view/map-view'
import { mapStyle } from '~/shared/geo/view/skin'
import { Button, IconButton } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Globe } from '~/shared/ui/Globe'
import { FlagIcon, MinusIcon, PlusIcon, WholeWorldIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'
import { Pips, type Pip } from '~/shared/ui/Pips'
import { Sheet } from '~/shared/ui/Sheet'
import { TimerBar } from '~/shared/ui/TimerBar'
import { Toast } from '~/shared/ui/Toast'
import { useToast } from '~/shared/ui/useToast'

import { guess, hint, nextEntry, playResult, startRound } from './functions'
import { NEEDS_PLUS, NO_ROUND, NOT_OVER_YET, OUT_OF_HINTS } from './inputs'
import { localDate, localZone } from './local-date'
import { RevealCard } from './RevealCard'
import { crowdLine, entryLine, revealText, scoredAnswer } from './reveal-text'
import { Results, type RoundResult } from './Results'

type Entry = NonNullable<Awaited<ReturnType<typeof nextEntry>>> & { playId: number }
type Pin = { lat: number; lon: number; under: Feature | null }
type Reveal = Awaited<ReturnType<typeof guess>> & { pin: Pin | null }

const LOW_SECONDS = 5

/** The logo (D24), or the initials when there is none or it fails to load. */
function EntryBadge({ logo, initials }: { logo: string | null; initials: string }) {
  const [failed, setFailed] = useState(false)
  const box =
    'flex size-13 flex-none items-center justify-center rounded-[14px] border-3 border-ink'
  if (logo && !failed)
    return (
      <span className={`${box} overflow-hidden bg-paper`}>
        <img
          data-testid="entry-logo"
          src={logo}
          alt=""
          className="size-full object-contain"
          onError={() => setFailed(true)}
        />
      </span>
    )
  return (
    <span
      data-testid="entry-initials"
      aria-hidden="true"
      className={`${box} bg-sun text-xl font-extrabold`}
    >
      {initials}
    </span>
  )
}

// which answer the report sheet names, as the prototype words it
const reportWho = (name: string, text: { place: string; region: string }) =>
  `${name}: ${text.place}, ${text.region}`

// written once: the centred column of the web layout, and the line above the dock
const WEB_COLUMN =
  'web:inset-x-auto web:left-1/2 web:w-[min(460px,calc(100%-40px))] web:-translate-x-1/2'
const ABOVE_DOCK = 'bottom-[calc(var(--dock-h)+22px+env(safe-area-inset-bottom))]'

// what the server says of a past round that cannot be played
const REFUSALS = [NEEDS_PLUS, NO_ROUND, NOT_OVER_YET]

// Starts today's round, or the past one of `date`, or resumes it at the first entry not
// yet guessed (D16).
async function begin(date?: string) {
  await ensureGuest()
  const today = localDate()
  const tz = localZone()
  const { playId, idx } = await startRound({
    data: date ? { mode: 'archive', date, today, tz } : { mode: 'daily', date: today, tz },
  })
  // an entry left open past its time is closed as missed by `nextEntry`, so the grades are read after it
  const entry = idx < 5 ? await nextEntry({ data: { playId } }) : null
  const earlier = await playResult({ data: { playId } })
  return { earlier, entry: entry && { playId, ...entry } }
}

// each answer at its own index
const gradesByIndex = (rows: { idx: number; grade: Grade }[]) =>
  rows.reduce<Grade[]>((all, g) => Object.assign(all, { [g.idx]: g.grade }), [])

const pinLabel = (pin: Pin | null) => {
  if (!pin) return 'Tap the map to drop a pin'
  if (!pin.under) return 'Open sea. Tap land to pin.'
  const { r, c } = pin.under
  return r && r !== c ? `${r}, ${c}` : c
}

/** `date` is the past round being replayed; without it, today's round. */
export function PlayScreen({ date }: { date?: string }) {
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
  // the grade of each entry, placed by its index
  const [grades, setGrades] = useState<(Grade | undefined)[]>([])
  const [total, setTotal] = useState(0)
  const [result, setResult] = useState<RoundResult | null>(null)
  const [leaving, setLeaving] = useState(false)
  // the countries the hint named for the open entry, and the sheet that says the free hint is spent
  const [hinted, setHinted] = useState<string[] | null>(null)
  const [outOfHints, setOutOfHints] = useState(false)
  // the entries reported this visit (a reload shows the next entry, never the same reveal)
  const [reported, setReported] = useState<number[]>([])
  const [reporting, setReporting] = useState(false)
  const [toast, showToast] = useToast()
  const navigate = useNavigate()
  // where this round was started from
  const back = () => void navigate({ to: date ? '/archive' : '/' })

  const fail = (error: unknown) => {
    console.error(error)
    setMessage('Something went wrong. Reload to try again.')
  }

  useEffect(() => {
    // once, even when React runs effects twice
    if (started.current) return
    started.current = true
    begin(date)
      .then(({ earlier, entry: next }) => {
        setGrades(gradesByIndex(earlier.guesses))
        setTotal(earlier.total)
        if (!next) return setResult(earlier)
        open.current = next
        setMsLeft(next.msLeft)
        setEntry(next)
      })
      .catch((error: unknown) => {
        // an address typed by hand; the archive shows which rounds can be played
        if (date && error instanceof Error && REFUSALS.includes(error.message))
          return void navigate({ to: '/archive', replace: true })
        fail(error)
      })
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
    // time can run out under an open sheet
    setLeaving(false)
    setOutOfHints(false)
    setReporting(false)
    const sent = placed.current
    const { playId, idx } = current
    guess({ data: { playId, idx, ...(sent && { lat: sent.lat, lon: sent.lon }) } })
      // a pin that arrived too late did not count
      .then((answer) => {
        setGrades((before) => Object.assign([...before], { [idx]: answer.grade }))
        setTotal(answer.total)
        setReveal({ ...answer, pin: answer.timedOut ? null : sent })
      })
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

  // the next entry, or the results after the fifth
  const next = () => {
    if (!entry || !reveal) return
    const { playId, idx } = entry
    const step =
      idx >= 4
        ? playResult({ data: { playId } }).then(setResult)
        : nextEntry({ data: { playId } }).then((following) => {
            if (!following) return playResult({ data: { playId } }).then(setResult)
            placed.current = null
            open.current = { playId, ...following }
            map.current?.view.setMarks({})
            setPin(null)
            setHinted(null)
            setReveal(null)
            setMsLeft(following.msLeft)
            setEntry({ playId, ...following })
          })
    step.catch(fail)
  }

  // the free hint: the country of every right answer, and the map goes to the first
  const takeHint = () => {
    if (!entry) return
    hint({ data: { playId: entry.playId, idx: entry.idx } })
      .then(({ countries }) => {
        setHinted(countries)
        map.current?.view.jump(countries[0]!)
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.message === OUT_OF_HINTS) setOutOfHints(true)
        else fail(error)
      })
  }

  const switchTo = (next: MapMode) => {
    map.current?.view.setMode(next)
    setMode(next)
  }
  const isReported = !!entry && reported.includes(entry.entryId)
  const seconds = Math.ceil(msLeft / 1000)
  const pips: Pip[] = Array.from(
    { length: 5 },
    (_, i) => grades[i] ?? (i === entry?.idx ? 'now' : 'todo'),
  )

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
        {entry && (
          <div className="pointer-events-auto flex items-center justify-between gap-2">
            <Button className="h-9 px-3 text-sm font-bold" onClick={() => setLeaving(true)}>
              Leave
            </Button>
            <Pips pips={pips} />
            <Chip tone="sun">
              <span data-testid="score-chip">{total.toLocaleString('en-US')}</span>
            </Chip>
          </div>
        )}
        {entry && (
          <Panel className="flex items-center gap-3 px-3.5 py-3">
            <EntryBadge key={entry.entryId} logo={entry.logo} initials={entry.initials} />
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
              {TIER[entry.tier]}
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
          <p className="font-bold">{message}</p>
        ) : reveal && entry ? (
          <div className="flex flex-col gap-3">
            <RevealCard
              grade={reveal.grade}
              points={reveal.points}
              text={revealText(entry.kind, reveal)}
              crowd={reveal.crowd && crowdLine(reveal.crowd)}
            />
            <div className="flex gap-2.5">
              <IconButton
                label={isReported ? 'Report sent' : 'Report this answer'}
                disabled={isReported}
                onClick={() => setReporting(true)}
              >
                <FlagIcon />
              </IconButton>
              <Button className="flex-1" look="primary" onClick={next}>
                {entry.idx >= 4 ? 'See results' : 'Next'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="font-bold">{pinLabel(pin)}</p>
            {hinted && (
              <p data-testid="hint" className="font-bold">
                Hint: {hinted.join(' or ')}. This entry scores at most 500.
              </p>
            )}
            <div className="flex gap-2.5">
              <Button disabled={!entry} onClick={takeHint}>
                Hint
              </Button>
              <Button className="flex-1" look="primary" disabled={!entry || !pin} onClick={lock}>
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
      {entry && reveal && (
        <ReportSheet
          key={entry.entryId}
          open={reporting}
          entryId={entry.entryId}
          who={reportWho(entry.name, revealText(entry.kind, reveal))}
          date={localDate}
          onClose={() => setReporting(false)}
          onSent={() => {
            setReported((before) => [...before, entry.entryId])
            setReporting(false)
            showToast('Thanks. We will check this answer.')
          }}
        />
      )}
      <Toast message={toast} />
      <Sheet open={leaving} title="Leave this round?" onClose={() => setLeaving(false)}>
        <p>
          Your round is saved. {date ? 'Open it again from the Archive' : 'Come back today'} to
          carry on from here. The timer keeps running while you are away, and an entry that runs out
          of time scores 0.
        </p>
        <Button look="primary" onClick={() => setLeaving(false)}>
          Keep playing
        </Button>
        <Button onClick={back}>Leave</Button>
      </Sheet>
    </main>
  )
}
