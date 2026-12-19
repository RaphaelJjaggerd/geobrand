// Playing a room (PRD §3.8, §3.12): the daily play screen's map, entry card and timer, but the
// service holds the clock and the entries, and the reveal shows every player's points.
import { useEffect, useRef, useState } from 'react'

import type { Grade } from '~/core/scoring'
import { TIER } from '~/core/scoring'
import {
  CARD_LINE,
  CARD_TAG,
  EntryBadge,
  entryLine,
  MapShell,
  pinLabel,
  placeRevealText,
  RevealCard,
  revealText,
  scoredAnswer,
  type MapRef,
  type Pin,
} from '~/features/play'
import { DayBadge, PillTag } from '~/shared/ui/Badge'
import { Button } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Panel } from '~/shared/ui/Panel'
import { Pips, type Pip } from '~/shared/ui/Pips'
import { TimerBar, LOW_SECONDS } from '~/shared/ui/TimerBar'

import type { useRoom } from './Lobby'

type Room = ReturnType<typeof useRoom>

export function RoomPlay({ room, onLeave }: { room: Room; onLeave: () => void }) {
  const { entry, reveal, state } = room
  const map = useRef<MapRef | null>(null)
  // read by the map's tap and by the timer, which outlive a render
  const placed = useRef<Pin | null>(null)
  const locked = useRef(false)
  const [ready, setReady] = useState(false)
  const [pin, setPin] = useState<Pin | null>(null)
  const [sent, setSent] = useState(false)
  const [msLeft, setMsLeft] = useState(0)
  const [grades, setGrades] = useState<(Grade | undefined)[]>([])
  const [total, setTotal] = useState(0)
  const me = state?.you

  const lock = () => {
    if (!entry || locked.current) return
    locked.current = true
    setSent(true)
    const at = placed.current
    room.send({ type: 'lock', idx: entry.idx, ...(at && { lat: at.lat, lon: at.lon }) })
  }
  // the timer outlives a render, and must lock the entry it was started for
  const lockNow = useRef(lock)
  lockNow.current = lock

  // a new entry: nothing placed, nothing sent
  useEffect(() => {
    placed.current = null
    locked.current = false
    setPin(null)
    setSent(false)
    map.current?.view.setMarks({})
  }, [entry?.idx])

  // counts down from the service's time left, and locks at zero
  useEffect(() => {
    if (!entry || reveal) return
    const timer = setInterval(() => {
      const left = Math.max(0, entry.at + entry.msLeft - performance.now())
      setMsLeft(left)
      if (left > 0) return
      clearInterval(timer)
      lockNow.current()
    }, 100)
    return () => clearInterval(timer)
  }, [entry, reveal])

  // a places room's item has a place kind, and its answers are shaded rather than dotted
  const place = entry && entry.kind !== 'brand' && entry.kind !== 'athlete' ? entry.kind : null
  const person = entry && (entry.kind === 'brand' || entry.kind === 'athlete') ? entry.kind : null
  // a country or region is shaded, not dotted
  const shaded = place === 'country' || place === 'region'
  const mine = reveal?.board.find((row) => row.id === me)

  // the score chip and the pips follow the reveals
  useEffect(() => {
    if (!reveal || !mine) return
    setGrades((before) => Object.assign([...before], { [reveal.idx]: mine.grade }))
    setTotal(mine.total)
  }, [reveal, mine])

  // the right place lights up, and a line runs from the pin to it
  useEffect(() => {
    if (!reveal || !mine || !ready) return
    const { view, geo } = map.current!
    const answer = scoredAnswer({ answers: reveal.answers, matched: mine.matched })
    const at = mine.pin && placed.current
    view.setMarks({
      guess: at,
      guessF: at && mine.grade !== 'good' ? at.under : null,
      answers: shaded ? [] : reveal.answers,
      answerFs: [...geo.FR, ...geo.FC].filter((f) =>
        reveal.answers.some((a) => f.c === a.c && (place === 'country' || f.r === a.r || !f.r)),
      ),
      line: at && !(shaded && mine.grade === 'good') ? [at, answer] : null,
    })
    const frame = requestAnimationFrame(() => {
      view.measure()
      if (at && !shaded) view.fit(at, answer)
      else if (place === 'country') view.jump(answer.c)
      else view.animateTo(answer.lat, answer.lon, 0.12, 600)
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal, mine, ready])

  const tap = (next: Pin) => {
    placed.current = next
    setPin(next)
  }

  const seconds = Math.ceil(msLeft / 1000)
  const pips: Pip[] = Array.from(
    { length: 5 },
    (_, i) => grades[i] ?? (i === entry?.idx ? 'now' : 'todo'),
  )

  return (
    <MapShell
      map={map}
      onReady={() => setReady(true)}
      canPin={() => !!entry && !reveal && !locked.current}
      onPin={tap}
      fitWhen={!!entry && !reveal}
      fitKey={entry?.idx}
      top={
        <>
          {entry && (
            <div className="pointer-events-auto flex items-center justify-between gap-2">
              <Button className="h-9 px-3 text-sm font-bold" onClick={onLeave}>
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
              {place ? (
                <span
                  aria-hidden="true"
                  className="flex size-13 flex-none items-center justify-center rounded-[14px] border-3 border-ink bg-sun text-xl font-extrabold"
                >
                  {entry.initials}
                </span>
              ) : (
                <EntryBadge key={entry.entryId} logo={entry.logo} initials={entry.initials} />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <h1
                  data-testid="entry-name"
                  className="truncate text-[26px] font-extrabold leading-tight tracking-tight"
                >
                  {entry.name}
                </h1>
                <span className="truncate text-sm">
                  {place ? CARD_LINE[place] : entryLine(person ?? 'brand', entry.label, entry.year)}
                </span>
              </span>
              <span className="whitespace-nowrap rounded-lg border-2 border-ink bg-mist px-1.5 py-0.5 text-xs font-bold">
                {place ? CARD_TAG[place] : TIER[entry.tier!]}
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
        reveal && entry && mine ? (
          <div className="flex flex-col gap-3">
            <RevealCard
              grade={mine.grade}
              points={mine.points}
              text={
                place
                  ? placeRevealText({
                      kind: place,
                      name: entry.name,
                      answers: reveal.answers,
                      ai: mine.matched === 'origin' ? 1 : 0,
                      country: mine.grade !== 'bad',
                      region: mine.grade === 'good',
                      km: mine.pin ? mine.km : null,
                    })
                  : revealText(person ?? 'brand', {
                      answers: reveal.answers,
                      grade: mine.grade,
                      km: mine.km,
                      matched: mine.matched,
                      timedOut: mine.timedOut,
                    })
              }
              crowd={null}
            />
            <ol className="flex flex-col gap-1.5" data-testid="scoreboard">
              {reveal.board.map((row, rank) => (
                <li
                  key={row.id}
                  data-you={row.id === me || undefined}
                  className={`flex items-center gap-2.5 rounded-xl border-2 border-ink px-2.5 py-1 ${row.id === me ? 'bg-sun' : 'bg-paper'}`}
                >
                  <DayBadge small>{rank + 1}</DayBadge>
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="truncate text-sm font-bold">{row.nickname}</span>
                    <span className="flex-none text-xs" data-testid="board-km">
                      {row.pin ? `${Math.round(row.km ?? 0).toLocaleString('en-US')} km` : 'No pin'}
                    </span>
                  </span>
                  <PillTag tone="sun">
                    <span data-testid="board-points">+{row.points.toLocaleString('en-US')}</span>
                  </PillTag>
                  <span className="text-[15px] font-extrabold tabular-nums">
                    {row.total.toLocaleString('en-US')}
                  </span>
                </li>
              ))}
            </ol>
            {reveal.last ? (
              <Button look="sunBig" onClick={room.finish}>
                See the standings
              </Button>
            ) : (
              <p className="text-sm font-bold">The next entry comes up in a moment.</p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="font-bold">
              {sent ? 'Locked in. Waiting for the others.' : pinLabel(pin)}
            </p>
            <Button look="sunBig" disabled={!entry || !pin || sent} onClick={lock}>
              Lock it in
            </Button>
          </div>
        )
      }
    />
  )
}
