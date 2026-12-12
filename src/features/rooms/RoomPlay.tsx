// Playing a room (PRD §3.8, §3.12): the daily play screen's map, entry card and timer, but the
// service holds the clock and the entries, and the reveal shows every player's points.
import { useEffect, useRef, useState } from 'react'

import type { Grade } from '~/core/scoring'
import { TIER } from '~/core/scoring'
import {
  EntryBadge,
  entryLine,
  LOW_SECONDS,
  MapShell,
  pinLabel,
  RevealCard,
  revealText,
  scoredAnswer,
  type MapRef,
  type Pin,
} from '~/features/play'
import { Button } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Panel } from '~/shared/ui/Panel'
import { Pips, type Pip } from '~/shared/ui/Pips'
import { Row } from '~/shared/ui/Row'
import { TimerBar } from '~/shared/ui/TimerBar'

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

  // the whole world, fitted between the cards once the entry card is there
  useEffect(() => {
    if (!entry || !ready || reveal) return
    const frame = requestAnimationFrame(() => {
      map.current!.view.measure()
      map.current!.view.reset()
    })
    return () => cancelAnimationFrame(frame)
  }, [entry?.idx, ready, !!reveal])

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
      answers: reveal.answers,
      answerFs: [...geo.FR, ...geo.FC].filter((f) =>
        reveal.answers.some((a) => f.c === a.c && (!f.r || f.r === a.r)),
      ),
      line: at ? [at, answer] : null,
    })
    const frame = requestAnimationFrame(() => {
      view.measure()
      if (at) view.fit(at, answer)
      else view.animateTo(answer.lat, answer.lon, 0.12, 600)
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal, mine, ready])

  const tap = (lat: number, lon: number) => {
    if (!entry || reveal || locked.current || !map.current) return
    const next = { lat, lon, under: map.current.geo.hit(lat, lon) }
    placed.current = next
    setPin(next)
    map.current.view.setMarks({ guess: next, guessF: next.under })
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
      onTap={tap}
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
        reveal && entry && mine ? (
          <div className="flex flex-col gap-3">
            <RevealCard
              grade={mine.grade}
              points={mine.points}
              text={revealText(entry.kind, {
                answers: reveal.answers,
                grade: mine.grade,
                km: mine.km,
                matched: mine.matched,
                timedOut: mine.timedOut,
              })}
              crowd={null}
            />
            <ul className="flex flex-col gap-1.5" data-testid="scoreboard">
              {reveal.board.map((row) => (
                <li key={row.id}>
                  <Row
                    you={row.id === me}
                    title={`${row.nickname}${row.id === me ? ' (you)' : ''}`}
                    sub={
                      row.timedOut
                        ? 'No pin'
                        : `${Math.round(row.km ?? 0).toLocaleString('en-US')} km`
                    }
                  >
                    <b data-testid="board-points" className="tabular-nums">
                      +{row.points.toLocaleString('en-US')}
                    </b>
                    <span className="tabular-nums">{row.total.toLocaleString('en-US')}</span>
                  </Row>
                </li>
              ))}
            </ul>
            {reveal.last ? (
              <Button look="primary" onClick={room.finish}>
                Back to the lobby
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
            <Button look="primary" disabled={!entry || !pin || sent} onClick={lock}>
              Lock it in
            </Button>
          </div>
        )
      }
    />
  )
}
