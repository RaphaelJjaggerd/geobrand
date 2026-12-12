// The lobby, the Play friends view's second state (PRD §3.8, §3.12): the room's code, an invite
// link and the players, live from the rooms service.
import { useEffect, useRef, useState } from 'react'

import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'

export type Joined = { code: string; token: string; wsUrl: string }

type Seat = { id: string; nickname: string; host: boolean; connected: boolean }
type State = { code: string; size: number; players: Seat[] }

/** The room's live state from the service, and a way to say "I leave" before the view closes. */
export function useRoom(joined: Joined | null) {
  const [state, setState] = useState<State | null>(null)
  const [gone, setGone] = useState(false)
  const socket = useRef<WebSocket | null>(null)

  useEffect(() => {
    setState(null)
    setGone(false)
    if (!joined) return
    const url = new URL(joined.wsUrl)
    url.searchParams.set('token', joined.token)
    const ws = new WebSocket(url)
    socket.current = ws
    ws.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as State & { type: string }
      if (message.type === 'lobby') setState(message)
    }
    ws.onclose = (event) => {
      // closed by the service for a reason: the room is not there, or this seat was taken over
      if (event.code >= 4000) setGone(true)
    }
    return () => {
      socket.current = null
      ws.close()
    }
  }, [joined])

  /** Leaves for good: the service frees the seat; a plain close would keep it. */
  const leave = () => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'leave' }))
    else ws?.close()
  }
  return { state, gone, leave }
}

export function Lobby({
  joined,
  state,
  gone,
}: {
  joined: Joined
  state: State | null
  gone: boolean
}) {
  const [copied, setCopied] = useState(false)
  const link = `${window.location.origin}/rooms?join=${encodeURIComponent(joined.code)}`

  const copy = () => {
    void navigator.clipboard?.writeText(link).then(() => setCopied(true))
  }

  return (
    <>
      <Panel className="grid gap-1 p-4 text-center" data-testid="in-room">
        <span className="text-sm">Room code</span>
        <b className="text-[34px] font-extrabold tracking-tight" data-testid="room-code">
          {joined.code}
        </b>
        <span className="text-sm break-all" data-testid="invite-link">
          {link}
        </span>
        <Button look="sun" onClick={copy}>
          {copied ? 'Copied' : 'Copy invite link'}
        </Button>
      </Panel>
      <Panel className="grid gap-2 p-4">
        <b className="text-lg">
          Players{state ? ` (${state.players.length} of ${state.size})` : ''}
        </b>
        {gone ? (
          <span className="text-sm">This room is no longer open here.</span>
        ) : !state ? (
          <span className="text-sm">Connecting…</span>
        ) : (
          <ul className="grid gap-1" data-testid="players">
            {state.players.map((player) => (
              <li key={player.id} className="flex items-center justify-between gap-2">
                <span className="font-bold">{player.nickname}</span>
                <span className="text-sm">
                  {player.host ? 'Host' : ''}
                  {player.connected ? '' : ' (away)'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  )
}
