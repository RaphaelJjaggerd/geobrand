// The play screen for one entry (PRD §3.12): the map fills the window, the entry
// card and the dock float over it. A round is five of them; the last ends on the results.
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { PREVIEW_LOCKED, PREVIEW_NEEDS_ACCOUNT, PREVIEW_ONE_GAME } from '~/core/preview'
import { TIER, type Grade } from '~/core/scoring'
import { ensureGuest } from '~/features/account'
import { hintWarning, myContests } from '~/features/contests'
import { ReportSheet } from '~/features/report'
import { Button, IconButton } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { FlagIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'
import { Pips, type Pip } from '~/shared/ui/Pips'
import { Sheet } from '~/shared/ui/Sheet'
import { TimerBar, LOW_SECONDS } from '~/shared/ui/TimerBar'
import { Toast } from '~/shared/ui/Toast'
import { useToast } from '~/shared/ui/useToast'

import { AdView } from './ad-provider'
import { adsOn, guess, hint, nextEntry, playResult, startRound } from './functions'
import { NEEDS_PLUS, NO_ROUND, NOT_OVER_YET, ONE_AD, OUT_OF_HINTS, PRACTICE_LIMIT } from './inputs'
import { localDate, localZone } from './local-date'
import { MapShell, pinLabel, type MapRef, type Pin } from './MapShell'
import { RevealCard } from './RevealCard'
import { crowdLine, entryLine, revealText, scoredAnswer } from './reveal-text'
import { Results, type RoundResult } from './Results'

type Entry = NonNullable<Awaited<ReturnType<typeof nextEntry>>> & { playId: number }
type Reveal = Awaited<ReturnType<typeof guess>> & { pin: Pin | null }

/** The logo (D24), or the initials when there is none or it fails to load. */
export function EntryBadge({ logo, initials }: { logo: string | null; initials: string }) {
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

// what the server says of a past round that cannot be played
const REFUSALS = [NEEDS_PLUS, NO_ROUND, NOT_OVER_YET]

// Starts today's round, or the past one of `date`, or a new practice round, or resumes a round
// at the first entry not yet guessed (D16).
async function begin(date?: string, practice?: boolean) {
  await ensureGuest()
  const today = localDate()
  const tz = localZone()
  const { playId, idx } = await startRound({
    data: practice
      ? { mode: 'practice', today, tz }
      : date
        ? { mode: 'archive', date, today, tz }
        : { mode: 'daily', date: today, tz },
  })
  // an entry left open past its time is closed as missed by `nextEntry`, so the grades are read after it
  const entry = idx < 5 ? await nextEntry({ data: { playId } }) : null
  const earlier = await playResult({ data: { playId } })
  return { earlier, entry: entry && { playId, ...entry } }
}

// each answer at its own index
const gradesByIndex = (rows: { idx: number; grade: Grade }[]) =>
  rows.reduce<Grade[]>((all, g) => Object.assign(all, { [g.idx]: g.grade }), [])

/**
 * `date` is the past round being replayed; without it, today's round. `practice` plays a new
 * brands practice round instead; it is not kept to resume, so leaving it ends it.
 */
export function PlayScreen({
  date,
  practice,
  onAgain,
}: {
  date?: string
  practice?: boolean
  // starts another practice round
  onAgain?: () => void
}) {
  const map = useRef<MapRef | null>(null)
  // read by the map's tap and by the timer, which outlive a render
  const placed = useRef<Pin | null>(null)
  const open = useRef<Entry | null>(null)
  const started = useRef(false)

  const [ready, setReady] = useState(false)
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
  // the ads flag, and the ad playing for the open entry (its token, issued by `hint`)
  const [adsAllowed, setAdsAllowed] = useState(false)
  const [ad, setAd] = useState<string | null>(null)
  // the entries reported this visit (a reload shows the next entry, never the same reveal)
  const [reported, setReported] = useState<number[]>([])
  const [reporting, setReporting] = useState(false)
  // the contests where the next hint would count 0, asked before it is taken
  const [warned, setWarned] = useState<string[] | null>(null)
  // the player's places in their contests, shown on a daily round's results
  const [places, setPlaces] = useState<{ partnerName: string; place: number }[]>([])
  const [toast, showToast] = useToast()
  const navigate = useNavigate()
  // where this round was started from
  // a practice round is left with `replace`, so Back does not reopen /practice and start another
  const back = () => void navigate({ to: date ? '/archive' : '/', replace: practice })

  const fail = (error: unknown) => {
    console.error(error)
    setMessage('Something went wrong. Reload to try again.')
  }

  useEffect(() => {
    // once, even when React runs effects twice
    if (started.current) return
    started.current = true
    begin(date, practice)
      .then(({ earlier, entry: next }) => {
        setGrades(gradesByIndex(earlier.guesses))
        setTotal(earlier.total)
        if (!next) return setResult(earlier)
        open.current = next
        setMsLeft(next.msLeft)
        setEntry(next)
      })
      .catch((error: unknown) => {
        // the preview shuts a guest out: the landing page asks them to sign up
        if (error instanceof Error && error.message === PREVIEW_NEEDS_ACCOUNT)
          return void navigate({ to: '/', replace: true })
        // the one game is used: Today shows the waitlist
        if (error instanceof Error && error.message === PREVIEW_ONE_GAME)
          return void navigate({ to: '/', replace: true })
        // a replay asked for by its address: the Archive says when it opens
        if (date && error instanceof Error && error.message === PREVIEW_LOCKED)
          return void navigate({ to: '/archive', replace: true })
        // the free practice rounds are used: Plus is the way on
        if (practice && error instanceof Error && error.message === PRACTICE_LIMIT)
          return void navigate({ to: '/plus', replace: true })
        // an address typed by hand; the archive shows which rounds can be played
        if (date && error instanceof Error && REFUSALS.includes(error.message))
          return void navigate({ to: '/archive', replace: true })
        fail(error)
      })
  }, [])

  const tap = (next: Pin) => {
    placed.current = next
    setPin(next)
  }

  // sends the placed pin, or no pin when there is none; once per entry
  const lock = useCallback(() => {
    const current = open.current
    if (!current) return
    open.current = null
    // time can run out under an open sheet
    setLeaving(false)
    setOutOfHints(false)
    setReporting(false)
    setAd(null)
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

  // when the entry's time runs out on this page's clock; an ad hint's reward moves it
  const endAt = useRef(0)
  useEffect(() => {
    if (entry) endAt.current = performance.now() + entry.msLeft
  }, [entry])

  // counts down from the server's time left, and locks at zero; frozen while an ad plays
  useEffect(() => {
    if (!entry || reveal || ad) return
    const timer = setInterval(() => {
      const left = Math.max(0, endAt.current - performance.now())
      setMsLeft(left)
      if (left > 0) return
      clearInterval(timer)
      lock()
    }, 100)
    return () => clearInterval(timer)
  }, [entry, reveal, lock, ad])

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
            setAd(null)
            setReveal(null)
            setMsLeft(following.msLeft)
            setEntry({ playId, ...following })
          })
    step.catch(fail)
  }

  // a contest member is told first when this hint will count 0 there; anyone else just gets it
  const askHint = () => {
    if (!entry) return
    if (date || practice) return takeHint()
    hintWarning({ data: { playId: entry.playId, idx: entry.idx } })
      .then((answer) => (answer.contests.length ? setWarned(answer.contests) : takeHint()))
      // the warning is a courtesy: a failed check does not stand in the way of the hint
      .catch(() => takeHint())
  }

  // the free hint: the country of every right answer, and the map goes to the first
  const takeHint = () => {
    if (!entry) return
    hint({ data: { playId: entry.playId, idx: entry.idx } })
      .then((answer) => {
        if (!('countries' in answer)) return
        setHinted(answer.countries)
        map.current?.view.jump(answer.countries[0]!)
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.message === OUT_OF_HINTS) {
          setOutOfHints(true)
          adsOn().then(setAdsAllowed, () => setAdsAllowed(false))
        } else if (error instanceof Error && error.message === ONE_AD) {
          // this entry has had its ad: the sheet shows without the ad button
          setOutOfHints(true)
          setAdsAllowed(false)
        } else fail(error)
      })
  }

  // a rewarded ad for a hint: the server issues a token, the ad plays, its reward event posts it
  const watchAd = () => {
    if (!entry) return
    setOutOfHints(false)
    hint({ data: { playId: entry.playId, idx: entry.idx, ad: true, date: localDate() } })
      .then((issued) => {
        if ('token' in issued) setAd(issued.token)
      })
      .catch(fail)
  }

  const adRewarded = (token: string) => {
    fetch('/api/ads/reward', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (response) => {
        const body = (await response.json()) as {
          error?: string
          countries?: string[]
          msLeft?: number
        }
        if (!response.ok || !body.countries || body.msLeft === undefined)
          throw new Error(body.error ?? 'The ad reward was refused')
        // the server restarted this entry's clock when it granted the hint (D17)
        endAt.current = performance.now() + body.msLeft
        setMsLeft(body.msLeft)
        setHinted(body.countries)
        map.current?.view.jump(body.countries[0]!)
        setAd(null)
      })
      .catch((error: unknown) => {
        setAd(null)
        fail(error)
      })
  }

  // a daily round's results name the player's places in their contests
  useEffect(() => {
    if (!result || date || practice) return
    myContests()
      .then(({ mine }) =>
        setPlaces(
          mine.flatMap((c) =>
            c.place !== null && !c.ended ? [{ partnerName: c.partnerName, place: c.place }] : [],
          ),
        ),
      )
      // a guest has no contests; the results stand without the line
      .catch(() => setPlaces([]))
  }, [result])

  const isReported = !!entry && reported.includes(entry.entryId)
  const seconds = Math.ceil(msLeft / 1000)
  const pips: Pip[] = Array.from(
    { length: 5 },
    (_, i) => grades[i] ?? (i === entry?.idx ? 'now' : 'todo'),
  )

  if (result)
    return (
      <Results
        result={result}
        onHome={back}
        onAgain={practice ? onAgain : undefined}
        contests={places}
      />
    )

  return (
    <MapShell
      map={map}
      onReady={() => setReady(true)}
      canPin={() => !!open.current}
      onPin={tap}
      fitWhen={!!entry}
      fitKey={entry}
      top={
        <>
          {entry && (
            <div className="pointer-events-auto flex items-center justify-between gap-2">
              <Button
                className="h-9 px-3 text-sm font-bold"
                // a running ad stays: cancelling the sheet returns to it, a confirmed Leave unmounts it
                onClick={() => setLeaving(true)}
              >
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
        </>
      }
      dock={
        <>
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
                <Button disabled={!entry} onClick={askHint}>
                  Hint
                </Button>
                <Button className="flex-1" look="primary" disabled={!entry || !pin} onClick={lock}>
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
        {adsAllowed && (
          <Button look="sun" data-testid="watch-ad" onClick={watchAd}>
            Watch a short ad for a hint
          </Button>
        )}
        <Button look="primary" onClick={() => void navigate({ to: '/plus' })}>
          Go Plus
        </Button>
        <Button onClick={() => setOutOfHints(false)}>Not now</Button>
      </Sheet>
      <Sheet open={warned !== null} title="This hint counts 0" onClose={() => setWarned(null)}>
        {warned?.map((name) => (
          <p key={name} data-testid="hint-warning">
            This entry won't count in {name}.
          </p>
        ))}
        <p>It still counts toward your daily score, capped at 500 as usual.</p>
        <Button
          look="primary"
          onClick={() => {
            setWarned(null)
            takeHint()
          }}
        >
          Take the hint
        </Button>
        <Button onClick={() => setWarned(null)}>Not now</Button>
      </Sheet>
      {entry && ad && !reveal && (
        // keyed by the entry: moving on or a confirmed Leave ends the ad without a reward (F7)
        <AdView
          key={`${entry.playId}-${entry.idx}`}
          onReward={() => adRewarded(ad)}
          onClose={() => setAd(null)}
        />
      )}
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
        {practice ? (
          <p>
            A practice round is not kept. Leave now and it still counts as one of your rounds today.
          </p>
        ) : (
          <p>
            Your round is saved. {date ? 'Open it again from the Archive' : 'Come back today'} to
            carry on from here. The timer keeps running while you are away, and an entry that runs
            out of time scores 0.
          </p>
        )}
        <Button look="primary" onClick={() => setLeaving(false)}>
          Keep playing
        </Button>
        <Button onClick={back}>Leave</Button>
      </Sheet>
    </MapShell>
  )
}
