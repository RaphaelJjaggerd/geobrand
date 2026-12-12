// The service's signed calls to the app (PRD §3.8). Each carries the time and a signature over
// time, method and path with query, which the app checks with the same secret.
import type { Place } from '../src/core/places.ts'
import type { ScoredEntry } from '../src/core/scoring.ts'
import type { StandingRow } from '../src/core/rooms-wire.ts'
import { signCall } from '../src/core/rooms-signing.ts'

export type RoomInfo = {
  id: number
  code: string
  mode: string
  size: number
  timerSeconds: number
}

/** One entry of a round with its answer: the service scores with it and never sends it before the reveal. */
export type RoundEntry = ScoredEntry & {
  id: number
  name: string
  initials: string
  label: string
  year: number
  tier: 1 | 2 | 3
  logo: string | null
}

/** One item of a round: a brand or athlete, or in a places room a place with its answers. */
export type RoundItem = RoundEntry | Place

export type App = {
  /** The room as the app has it, or null when none is open. */
  fetchRoom(id: number): Promise<RoomInfo | null>
  /** The five items of a new game for the room, answers included. */
  fetchRound(id: number): Promise<RoundItem[]>
  /** Tells the app a player left for good, so it frees their seat. */
  postLeave(id: number, user: string): Promise<void>
  /** Tells the app the room has been empty long enough to close. */
  postClosed(id: number): Promise<void>
  /** Gives the app a finished game's standings to keep. */
  postResult(id: number, standings: StandingRow[]): Promise<void>
}

export function appAt(base: string, secret: string): App {
  const call = async (method: 'GET' | 'POST', address: string) => {
    const time = Math.floor(Date.now() / 1000)
    return fetch(new URL(address, base), {
      method,
      headers: {
        'x-rooms-time': String(time),
        'x-rooms-signature': signCall(secret, time, method, address),
      },
    })
  }
  return {
    async fetchRoom(id) {
      const response = await call('GET', `/api/rooms/room?id=${id}`)
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`The app refused the room fetch: ${response.status}`)
      return (await response.json()) as RoomInfo
    },
    async fetchRound(id) {
      const response = await call('GET', `/api/rooms/round?id=${id}`)
      if (!response.ok) throw new Error(`The app refused the round fetch: ${response.status}`)
      return ((await response.json()) as { entries: RoundItem[] }).entries
    },
    async postLeave(id, user) {
      const response = await call(
        'POST',
        `/api/rooms/leave?id=${id}&user=${encodeURIComponent(user)}`,
      )
      if (!response.ok) throw new Error(`The app refused the leave: ${response.status}`)
    },
    async postClosed(id) {
      const response = await call('POST', `/api/rooms/close?id=${id}`)
      if (!response.ok) throw new Error(`The app refused the close: ${response.status}`)
    },
    // the signature covers the address and not a body, so the standings travel in the query
    async postResult(id, standings) {
      const rows = encodeURIComponent(JSON.stringify(standings))
      const response = await call('POST', `/api/rooms/result?id=${id}&standings=${rows}`)
      if (!response.ok) throw new Error(`The app refused the result: ${response.status}`)
    },
  }
}
