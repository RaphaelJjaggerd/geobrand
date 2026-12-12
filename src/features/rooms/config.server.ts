// How the app reaches the rooms service (PRD §3.8). Server only. `jobs.ts` reads this file
// through `service-calls.server.ts`, so no `~/` imports.
import { secret } from '../../shared/platform/secrets.ts'

/** `ROOMS_SECRET`; a rooms call in production refuses without one, a development run has its own. */
export function roomsSecret() {
  const value = secret('ROOMS_SECRET')
  if (value) return value
  if (process.env.NODE_ENV === 'production') throw new Error('ROOMS_SECRET is not set')
  return 'development-only-rooms-secret'
}

/** The public WebSocket address `createRoom` and `joinRoom` return to the browser. */
export function roomsWsUrl() {
  const value = process.env.ROOMS_WS_URL
  if (value) return value
  if (process.env.NODE_ENV === 'production') throw new Error('ROOMS_WS_URL is not set')
  return 'ws://localhost:3200'
}

/** `ROOMS_URL`, where the app calls the rooms service (list live rooms, close a room). */
export function roomsUrl() {
  const value = process.env.ROOMS_URL
  if (value) return value
  if (process.env.NODE_ENV === 'production') throw new Error('ROOMS_URL is not set')
  return 'http://localhost:3200'
}
