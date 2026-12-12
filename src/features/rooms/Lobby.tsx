// The lobby, the Play friends view's second state (PRD §3.8, §3.12): the room's code, an invite
// link and the players, live from the rooms service.
import { useEffect, useRef, useState } from 'react'

import { lobbyMessage, type LobbyMessage } from '~/core/rooms-wire'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Row } from '~/shared/ui/Row'
import { Toast } from '~/shared/ui/Toast'
import { useToast } from '~/shared/ui/useToast'

export type Joined = { code: string; token: string; wsUrl: string }

/** The room's live state from the service, and a way to say "I leave" before the view closes. */
export function useRoom(joined: Joined | null) {
  const [state, setState] = useState<LobbyMessage | null>(null)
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
      const message = lobbyMessage.safeParse(JSON.parse(String(event.data)))
      if (message.success) setState(message.data)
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
  state: LobbyMessage | null
  gone: boolean
}) {
  const [toast, showToast] = useToast()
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
        <p className="text-sm">This room is no longer open here.</p>
      ) : !state ? (
        <p className="text-sm">Connecting…</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="players">
          {state.players.map((player) => (
            <li key={player.id}>
              <Row
                you={player.id === state.you}
                title={`${player.nickname}${player.id === state.you ? ' (you)' : ''}`}
                lead={
                  <span
                    aria-hidden="true"
                    className="grid size-8 flex-none place-items-center rounded-full border-3 border-ink bg-paper font-extrabold"
                  >
                    {player.nickname.charAt(0).toUpperCase()}
                  </span>
                }
              >
                <span className="rounded-full border-3 border-ink bg-paper px-2.5 text-xs font-bold">
                  {player.host ? 'Host' : player.connected ? 'Ready' : 'Away'}
                </span>
              </Row>
            </li>
          ))}
        </ul>
      )}
      <Toast message={toast} />
    </>
  )
}
