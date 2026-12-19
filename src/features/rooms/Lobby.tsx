// The lobby, the Play friends view's second state (PRD §3.8, §3.12): the room's code, an invite
// link and the players, live from the rooms service.
import { useEffect, useRef, useState } from 'react'

import {
  serverMessage,
  type clientMessage,
  type EntryMessage,
  type LobbyMessage,
  type RevealMessage,
  type StandingsMessage,
} from '~/core/rooms-wire'
import type { z } from 'zod'
import type { RoundResult } from '~/features/play'
import { DayBadge, PillTag } from '~/shared/ui/Badge'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Row } from '~/shared/ui/Row'
import { Toast } from '~/shared/ui/Toast'
import { useToast } from '~/shared/ui/useToast'

/** The entry on screen, and when it arrived, so the countdown is the service's time left. */
export type OpenEntry = EntryMessage & { at: number }

/** One of your own entries in a game: what the results screen lists. */
export type OwnRow = RoundResult['guesses'][number]

/** Whether you are host, and how many seats are connected: the service counts only those. */
export function seatCounts(state: LobbyMessage | null) {
  return {
    host: state?.players.find((p) => p.id === state.you)?.host === true,
    connected: state?.players.filter((p) => p.connected).length ?? 0,
  }
}

/** How many times in a row a dropped connection is tried again before the view gives up. */
const RECONNECT_TRIES = 10
/** What the room screen says when the service closed the room, and when the connection could not be mended. */
const ROOM_CLOSED = 'This room is no longer open here.'
const CONNECTION_LOST = 'The connection was lost. Reload the page to rejoin.'

export type Joined = { code: string; token: string; wsUrl: string }

/** The room's live state from the service, and a way to say "I leave" before the view closes. */
export function useRoom(joined: Joined | null) {
  const [state, setState] = useState<LobbyMessage | null>(null)
  const [gone, setGone] = useState('')
  const [entry, setEntry] = useState<OpenEntry | null>(null)
  const [reveal, setReveal] = useState<RevealMessage | null>(null)
  const [standings, setStandings] = useState<StandingsMessage | null>(null)
  const [own, setOwn] = useState<OwnRow[]>([])
  const [notice, setNotice] = useState('')
  const socket = useRef<WebSocket | null>(null)
  /** Set once the player leaves for good, so the close that follows is not a drop to mend. */
  const left = useRef(false)
  // the message handler outlives a render: it needs who you are and the entry on screen
  const you = useRef<string | undefined>(undefined)
  const shown = useRef<OpenEntry | null>(null)
  you.current = state?.you

  useEffect(() => {
    setState(null)
    setGone('')
    setEntry(null)
    setReveal(null)
    setStandings(null)
    setOwn([])
    setNotice('')
    left.current = false
    if (!joined) return
    const url = new URL(joined.wsUrl)
    url.searchParams.set('token', joined.token)
    // A connection lost without a reason (a locked phone, a weak signal) comes back to the same
    // seat with the same token (§3.8); the view is cleaned up, or the player has left, when not.
    let over = false
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      const ws = new WebSocket(url)
      socket.current = ws
      ws.onmessage = (event) => {
        // the first message, not the open: the service accepts a socket before it has the room
        tries = 0
        onMessage(event)
      }
      ws.onclose = (event) => {
        if (over || socket.current !== ws) return
        // closed by the service for a reason: the room is not there, or this seat was taken over
        if (event.code >= 4000) setGone(ROOM_CLOSED)
        else if (!left.current) {
          // out of tries: say so, not a frozen screen
          if (tries >= RECONNECT_TRIES) return setGone(CONNECTION_LOST)
          tries += 1
          timer = setTimeout(connect, Math.min(1000 * tries, 5000))
        }
      }
    }
    const onMessage = (event: MessageEvent) => {
      const message = serverMessage.safeParse(JSON.parse(String(event.data)))
      if (!message.success) return
      const got = message.data
      if (got.type === 'lobby') setState(got)
      else if (got.type === 'entry') {
        setReveal(null)
        setStandings(null)
        // a new game starts at its first entry
        if (got.idx === 0) setOwn([])
        shown.current = { ...got, at: performance.now() }
        setEntry(shown.current)
      } else if (got.type === 'reveal') {
        setReveal(got)
        const mine = got.board.find((row) => row.id === you.current)
        const opened = shown.current
        if (mine && opened?.idx === got.idx)
          setOwn((rows) => [
            ...rows.filter((row) => row.idx !== got.idx),
            {
              idx: got.idx,
              name: opened.name,
              // a place has no entry kind
              kind: opened.kind === 'brand' || opened.kind === 'athlete' ? opened.kind : undefined,
              answers: got.answers,
              points: mine.points,
              grade: mine.grade,
              km: mine.km,
              matched: mine.matched,
              hinted: false,
              timedOut: mine.timedOut,
            },
          ])
      } else if (got.type === 'standings') setStandings(got)
      else setNotice(got.text)
    }
    connect()
    return () => {
      over = true
      clearTimeout(timer)
      const ws = socket.current
      socket.current = null
      ws?.close()
    }
  }, [joined])

  /** Leaves for good: the service frees the seat; a plain close would keep it. */
  const leave = () => {
    left.current = true
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'leave' }))
    else ws?.close()
  }
  const send = (message: z.input<typeof clientMessage>) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message))
  }
  /** After the last reveal: on to the standings (or the lobby, if none came). */
  const finish = () => {
    setEntry(null)
    setReveal(null)
  }
  /** From the standings: back to the lobby. */
  const closeStandings = () => setStandings(null)
  return { state, gone, entry, reveal, standings, own, notice, leave, send, finish, closeStandings }
}

export function Lobby({
  joined,
  state,
  gone,
  notice,
  onStart,
}: {
  joined: Joined
  state: LobbyMessage | null
  gone: string
  notice: string
  onStart: () => void
}) {
  const [toast, showToast] = useToast()
  // the service counts only the seats that are connected
  const { connected } = seatCounts(state)
  const link = `${window.location.origin}/rooms?join=${encodeURIComponent(joined.code)}`

  const copy = () => {
    const done = navigator.clipboard?.writeText(link)
    if (!done) return showToast(`Copy this link:\n${link}`)
    done.then(
      () => showToast('Invite link copied'),
      () => showToast(`Copy this link:\n${link}`),
    )
  }

  return (
    <>
      <Panel className="grid justify-items-center gap-1 p-4 text-center" data-testid="in-room">
        <span className="text-sm">Room code</span>
        <b className="text-[34px] font-extrabold tracking-tight" data-testid="room-code">
          {joined.code}
        </b>
        <Button look="small" onClick={copy}>
          Copy invite link
        </Button>
      </Panel>
      <h2 className="text-lg font-extrabold">
        Players{state ? ` ${state.players.length} of ${state.size}` : ''}
      </h2>
      {gone ? (
        <p className="text-sm">{gone}</p>
      ) : !state ? (
        <p className="text-sm">Connecting…</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="players">
          {state.players.map((player) => (
            <li key={player.id}>
              <Row
                tone="sun"
                you={player.id === state.you}
                title={`${player.nickname}${player.id === state.you ? ' (you)' : ''}`}
                lead={<DayBadge>{player.nickname.charAt(0).toUpperCase()}</DayBadge>}
              >
                <PillTag tone="sun">
                  {player.host ? 'Host' : player.connected ? 'Ready' : 'Away'}
                </PillTag>
              </Row>
            </li>
          ))}
        </ul>
      )}
      {state?.playing && (
        <p data-testid="waiting" className="text-sm font-bold">
          A game is running. You play from the next one.
        </p>
      )}
      {state && !state.playing && state.players.find((p) => p.id === state.you)?.host && (
        <Button look="sunBig" disabled={connected < 2} onClick={onStart}>
          Start the game
        </Button>
      )}
      {state && connected < 2 && <p className="text-sm">A game needs at least 2 players.</p>}
      {notice && (
        <p role="alert" className="text-sm font-bold text-coral">
          {notice}
        </p>
      )}
      <Toast message={toast} />
    </>
  )
}
