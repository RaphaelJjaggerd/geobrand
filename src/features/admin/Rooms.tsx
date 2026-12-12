// The Rooms screen (PRD §3.9): the rooms the service holds, and a button to close one.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminCloseRoom } from './functions'

const route = getRouteApi('/admin/_panel/rooms')

export function Rooms() {
  const { reachable, rooms } = route.useLoaderData()
  const router = useRouter()
  const [notice, setNotice] = useState('')

  const close = async (id: number, code: string) => {
    const { disconnected } = await adminCloseRoom({ data: { id } })
    setNotice(
      disconnected
        ? `Room ${code} closed and its players disconnected.`
        : `Room ${code} closed. The rooms service did not hold it.`,
    )
    await router.invalidate()
  }

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Rooms</h1>
      <p className="mt-1 text-sm text-faded">
        Rooms the rooms service holds now. Closing one disconnects its players.
      </p>
      {!reachable && (
        <p role="alert" className="mt-4 font-bold">
          The rooms service did not answer.
        </p>
      )}
      <p className="mt-4 text-sm text-faded" role="status">
        {notice || `${rooms.length} live ${rooms.length === 1 ? 'room' : 'rooms'}`}
      </p>
      <ul className="mt-2 grid gap-3">
        {rooms.map((room) => {
          const connected = room.players.filter((p) => p.connected).length
          return (
            <li
              key={room.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-3 border-ink p-3"
            >
              <div className="grid gap-0.5 text-sm">
                <h2 className="text-lg font-extrabold">{room.code}</h2>
                <span>
                  Host {room.host ?? '—'} · {room.mode ?? '—'} ·{' '}
                  {room.playing ? 'playing' : 'in the lobby'}
                </span>
                <span>
                  {connected} connected of {room.players.length}
                  {room.size ? ` (up to ${room.size})` : ''}
                </span>
              </div>
              <Button look="plain" onClick={() => void close(room.id, room.code)}>
                Close room
              </Button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
