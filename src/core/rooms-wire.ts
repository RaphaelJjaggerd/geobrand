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
  /** A game is running: someone who joins now waits for the next one. */
  playing: z.boolean(),
})
export type LobbyState = z.infer<typeof lobbyState>

/** What a browser receives: the state, and which seat is its own. */
export const lobbyMessage = lobbyState.extend({ you: z.string() })
export type LobbyMessage = z.infer<typeof lobbyMessage>

/** What a browser sends: start the game (host), lock a pin (none when time ran out), or leave. */
export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('start') }),
  z.object({
    type: z.literal('lock'),
    idx: z.int(),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
  }),
])

/**
 * An entry the service shows: never its answer (that comes with the reveal). A places round's
 * item has a place kind, and no tier, label or year: `entryId` is its index, `label` is empty and
 * `year` 0.
 */
export const entryMessage = z.object({
  type: z.literal('entry'),
  idx: z.int(),
  entryId: z.int(),
  name: z.string(),
  initials: z.string(),
  kind: z.enum(['brand', 'athlete', 'country', 'region', 'city']),
  label: z.string(),
  year: z.int(),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable(),
  logo: z.string().nullable(),
  msLeft: z.number(),
  msTotal: z.number(),
})
export type EntryMessage = z.infer<typeof entryMessage>

const answer = z.object({
  lat: z.number(),
  lon: z.number(),
  c: z.string(),
  r: z.string(),
  city: z.string(),
})

/** One player's result for an entry, in the running order. */
export const boardRow = z.object({
  id: z.string(),
  nickname: z.string(),
  points: z.int(),
  total: z.int(),
  grade: z.enum(['good', 'close', 'bad']),
  km: z.number().nullable(),
  matched: z.enum(['base', 'origin']).nullable(),
  timedOut: z.boolean(),
  pin: z.object({ lat: z.number(), lon: z.number() }).nullable(),
})
export type BoardRow = z.infer<typeof boardRow>

/** Everyone's points for the entry, best total first, with the right answers. */
export const revealMessage = z.object({
  type: z.literal('reveal'),
  idx: z.int(),
  last: z.boolean(),
  answers: z.array(answer),
  board: z.array(boardRow),
})
export type RevealMessage = z.infer<typeof revealMessage>

/** One player's place at the end of a game. Players level on points share a place. */
export const standingRow = z.object({
  id: z.string(),
  nickname: z.string(),
  total: z.int(),
  place: z.int(),
})
export type StandingRow = z.infer<typeof standingRow>

/** The final standings, best first, sent after the last reveal. */
export const standingsMessage = z.object({
  type: z.literal('standings'),
  rows: z.array(standingRow),
})
export type StandingsMessage = z.infer<typeof standingsMessage>

/** The standings from a board already in running order: 1, 2, 2, 4. */
export function standingsOf(board: { id: string; nickname: string; total: number }[]) {
  return board.map(({ id, nickname, total }) => ({
    id,
    nickname,
    total,
    place: board.findIndex((row) => row.total === total) + 1,
  }))
}

/** A refusal in words, for example the start rule. */
export const noticeMessage = z.object({ type: z.literal('notice'), text: z.string() })

export const serverMessage = z.union([
  lobbyMessage,
  entryMessage,
  revealMessage,
  standingsMessage,
  noticeMessage,
])
export type ServerMessage = z.infer<typeof serverMessage>
