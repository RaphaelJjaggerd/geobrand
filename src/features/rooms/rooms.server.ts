// Create and join (PRD §3.8). The rooms service itself comes in 7.2b; until then a room is a
// row, a code and the tokens that will open it.
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { z } from 'zod'

import { hasPlus } from '~/shared/db/plus'
import { rooms, user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'

import { newCode, normalizeCode } from './code'
import {
  NEEDS_ACCOUNT,
  NO_ROOM,
  ROOMS_OFF,
  ROOM_FULL,
  SIZE_NEEDS_PLUS,
  SPEC_NEEDS_PLUS,
  type createInput,
  type joinInput,
} from './inputs'
import { signToken, validCall, type TokenPayload } from './signing'

type Db = PostgresJsDatabase<Record<string, unknown>>
type Caller = { userId: string; now: Date }
/** What the rooms service is reached with: the secret and the address the browser connects to. */
type Link = { secret: string; wsUrl: string }

const ATTEMPTS = 20

const open = (db: Db, id: number) =>
  db
    .select()
    .from(rooms)
    .where(and(eq(rooms.id, id), isNull(rooms.closedAt)))

async function rooming(db: Db) {
  const settings = await readSettings(db)
  if (!settings.flags.rooms) throw new Error(ROOMS_OFF)
  return settings
}

/** What a signed-in player may ask for, so the screen can offer it: null while rooms are off. */
export async function roomsInfo(db: Db, who: Caller) {
  const settings = await readSettings(db)
  if (!settings.flags.rooms) return null
  const plus = await hasPlus(db, who.userId, who.now)
  return { size: plus ? settings.roomSizePlus : settings.roomSizeFree }
}

/** A new room for a signed-in host; `code` makes the codes tried, which a test replaces. */
export async function createRoom(
  db: Db,
  who: Caller,
  input: z.infer<typeof createInput>,
  link: Link,
  code: () => string = newCode,
) {
  const settings = await rooming(db)
  const [host] = await db
    .select({ isAnonymous: user.isAnonymous, nickname: user.nickname, name: user.name })
    .from(user)
    .where(eq(user.id, who.userId))
  // a guest cannot host (§3.6)
  if (!host || host.isAnonymous) throw new Error(NEEDS_ACCOUNT)

  const plus = await hasPlus(db, who.userId, who.now)
  if (input.size > (plus ? settings.roomSizePlus : settings.roomSizeFree))
    throw new Error(plus ? `Rooms hold up to ${settings.roomSizePlus} players` : SIZE_NEEDS_PLUS)
  if (!plus && input.roundSpec.kind !== 'normal') throw new Error(SPEC_NEEDS_PLUS)

  // a clash with an open room's code is skipped by the unique index, and another is drawn
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const [room] = await db
      .insert(rooms)
      .values({
        code: code(),
        hostId: who.userId,
        mode: input.mode,
        size: input.size,
        roundSpec: input.roundSpec,
        players: [who.userId],
      })
      .onConflictDoNothing({ target: rooms.code, where: sql`${rooms.closedAt} is null` })
      .returning()
    if (!room) continue
    const token = tokenFor(
      { room: room.id, user: who.userId, nickname: host.nickname || host.name, role: 'host' },
      link,
    )
    return { code: room.code, ...token }
  }
  throw new Error('Could not make a room code, try again')
}

/** A seat in an open room, by its code, for anyone with a nickname. */
export async function joinRoom(db: Db, who: Caller, input: z.infer<typeof joinInput>, link: Link) {
  await rooming(db)
  const [room] = await db
    .select()
    .from(rooms)
    .where(and(eq(rooms.code, normalizeCode(input.code)), isNull(rooms.closedAt)))
  if (!room) throw new Error(NO_ROOM)

  // one statement takes the seat, so two joiners cannot both take the last one
  const [seated] = await db
    .update(rooms)
    .set({ players: sql`array_append(${rooms.players}, ${who.userId})` })
    .where(
      and(
        eq(rooms.id, room.id),
        isNull(rooms.closedAt),
        sql`not (${who.userId} = any(${rooms.players}))`,
        sql`cardinality(${rooms.players}) < ${rooms.size}`,
      ),
    )
    .returning({ id: rooms.id })
  // no seat taken: either this player has one already (a rejoin) or the room is full
  if (!seated) {
    const [now] = await open(db, room.id)
    if (!now) throw new Error(NO_ROOM)
    if (!now.players.includes(who.userId)) throw new Error(ROOM_FULL)
  }
  const token = tokenFor(
    {
      room: room.id,
      user: who.userId,
      nickname: input.nickname,
      role: room.hostId === who.userId ? 'host' : 'player',
    },
    link,
  )
  return { code: room.code, ...token }
}

const tokenFor = (payload: TokenPayload, link: Link) => ({
  token: signToken(payload, link.secret),
  wsUrl: link.wsUrl,
})

/** What the rooms service fetches when it first opens a room (PRD §3.8); null when none is open. */
export async function roomForService(db: Db, id: number) {
  const [room] = await open(db, id)
  if (!room) return null
  const settings = await readSettings(db)
  return { id: room.id, mode: room.mode, size: room.size, timerSeconds: settings.timerSeconds }
}

/**
 * `/api/rooms/room` (PRD §3.5, §3.8): the service's signed call to fetch a room. An unsigned,
 * wrongly signed or stale call is refused.
 */
export async function roomResponse(db: Db, request: Request, now: Date, secret: string) {
  const url = new URL(request.url)
  const signed = validCall(
    secret,
    {
      method: request.method,
      address: url.pathname + url.search,
      time: request.headers.get('x-rooms-time'),
      signature: request.headers.get('x-rooms-signature'),
    },
    now,
  )
  if (!signed) return new Response('Not signed', { status: 401 })
  const id = Number(url.searchParams.get('id'))
  const room = Number.isInteger(id) ? await roomForService(db, id) : null
  return room ? Response.json(room) : new Response('No such room', { status: 404 })
}
