// What the rooms service sends a browser (PRD §3.8). One schema, so the service and the lobby
// cannot drift apart.
import { z } from 'zod'

export const seat = z.object({
  id: z.string(),
  nickname: z.string(),
  host: z.boolean(),
  connected: z.boolean(),
})
export type Seat = z.infer<typeof seat>

/** The room's players, sent to every browser in it whenever they change. */
export const lobbyState = z.object({
  type: z.literal('lobby'),
  code: z.string(),
  size: z.int(),
  players: z.array(seat),
})
export type LobbyState = z.infer<typeof lobbyState>

/** What a browser receives: the state, and which seat is its own. */
export const lobbyMessage = lobbyState.extend({ you: z.string() })
export type LobbyMessage = z.infer<typeof lobbyMessage>
