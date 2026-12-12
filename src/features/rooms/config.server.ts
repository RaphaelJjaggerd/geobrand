// How the app reaches the rooms service (PRD §3.8). Server only.
import { secret } from '~/shared/platform/secrets'

/** `ROOMS_SECRET`; production refuses to run without one, a development run has its own. */
export function roomsSecret() {
  const value = secret('ROOMS_SECRET')
  if (value) return value
  if (process.env.NODE_ENV === 'production') throw new Error('ROOMS_SECRET is not set')
  return 'development-only-rooms-secret'
}

/** The public WebSocket address `createRoom` and `joinRoom` return to the browser. */
export const roomsWsUrl = () => process.env.ROOMS_WS_URL || 'ws://localhost:3200'
