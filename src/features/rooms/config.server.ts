// How the app reaches the rooms service (PRD §3.8). Server only.
import { secret } from '~/shared/platform/secrets'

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
