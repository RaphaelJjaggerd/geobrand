// The app's signed calls to the rooms service (PRD §3.8): list the live rooms, close one.
// `jobs.ts` reads this file, so no `~/` imports. The signature covers time, method and
// address, as for the service's calls to the app.
import { signCall } from '../../core/rooms-signing.ts'
import { roomsSecret, roomsUrl } from './config.server.ts'

/** A live room as the service holds it. */
export type LiveRoom = {
  id: number
  code: string
  /** Who holds the host role now (it passes on, so the app's row can be behind); null when no one does. */
  host?: string | null
  players: { nickname: string; connected: boolean }[]
  playing: boolean
}

export type ServiceCalls = {
  /** The live rooms, or null when the service cannot be reached. */
  list(): Promise<LiveRoom[] | null>
  /** Disconnects a room's players and drops it. False when the service could not be reached or does not hold it. */
  close(id: number): Promise<boolean>
}

export function serviceCalls(
  base: string = roomsUrl(),
  secret: string = roomsSecret(),
): ServiceCalls {
  const call = (method: 'GET' | 'POST', address: string) => {
    const time = Math.floor(Date.now() / 1000)
    return fetch(new URL(address, base), {
      method,
      signal: AbortSignal.timeout(5000),
      headers: {
        'x-rooms-time': String(time),
        'x-rooms-signature': signCall(secret, time, method, address),
      },
    })
  }
  return {
    async list() {
      try {
        const response = await call('GET', '/admin/rooms')
        if (!response.ok) return null
        return ((await response.json()) as { rooms: LiveRoom[] }).rooms
      } catch {
        return null
      }
    },
    async close(id) {
      try {
        return (await call('POST', `/admin/close?id=${id}`)).ok
      } catch {
        return false
      }
    },
  }
}
