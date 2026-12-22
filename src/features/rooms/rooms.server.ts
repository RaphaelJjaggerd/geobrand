// Create and join (PRD §3.8). The rooms service itself comes in 7.2b; until then a room is a
// row, a code and the tokens that will open it.
import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { z } from 'zod'

import { addDays, isPastEverywhere } from '~/core/dates'
import { standingRow } from '~/core/rooms-wire'
import { pickRound } from '~/core/picking'
import { pickPlaces } from '~/core/places'
import { PREVIEW_LOCKED, PREVIEW_NEEDS_ACCOUNT } from '~/core/preview'
import { placesSet } from '~/shared/db/places-set'
import { hasPlus } from '~/shared/db/plus'
import { shutByPreview, waitlisted } from '~/shared/db/preview'
import { categories, entries, roomResults, rooms, rounds, user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'
import type { Geo } from '~/shared/geo/engine/geo'

import { newCode, normalizeCode } from './code'
import {
  NEEDS_ACCOUNT,
  NO_ROOM,
  ROOMS_OFF,
  NO_CODE,
  NO_PAST_ROUND,
  NOT_OVER,
  ROOM_FULL,
  SIZE_NEEDS_PLUS,
  SPEC_NEEDS_PLUS,
  TOO_FEW,
  type RoundSpec,
  type createInput,
  type joinInput,
} from './inputs'
import { signToken, validCall, type TokenPayload } from '~/core/rooms-signing'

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

/** What a player, guest or not, may ask for, so the screen can offer it: null while rooms are off. */
export async function roomsInfo(db: Db, who: Caller) {
  const settings = await readSettings(db)
  if (!settings.flags.rooms) return null
  const plus = await hasPlus(db, who.userId, who.now)
  // the Plus choices are listed for everyone, so a free host sees them locked
  const live = await db
    .selectDistinct({ label: entries.label })
    .from(entries)
    .where(eq(entries.status, 'live'))
    .orderBy(entries.label)
  const named = await db
    .select({ slug: categories.slug, name: categories.name })
    .from(categories)
    .orderBy(categories.sortOrder)
  return {
    plus,
    size: plus ? settings.roomSizePlus : settings.roomSizeFree,
    categories: named,
    labels: live.map((row) => row.label),
  }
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
  if (await waitlisted(db, who.userId)) throw new Error(PREVIEW_LOCKED)

  const plus = await hasPlus(db, who.userId, who.now)
  if (input.size > (plus ? settings.roomSizePlus : settings.roomSizeFree))
    throw new Error(plus ? `Rooms hold up to ${settings.roomSizePlus} players` : SIZE_NEEDS_PLUS)
  if (!plus && input.roundSpec.kind !== 'normal') throw new Error(SPEC_NEEDS_PLUS)
  // a choice that cannot make a round is refused now, not when the host presses Start
  if (input.roundSpec.kind !== 'normal' && input.roundSpec.kind !== 'places')
    await candidates(db, input.roundSpec, who.now)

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
  throw new Error(NO_CODE)
}

/** A seat in an open room, by its code, for anyone with a nickname. */
export async function joinRoom(db: Db, who: Caller, input: z.infer<typeof joinInput>, link: Link) {
  await rooming(db)
  if (await shutByPreview(db, who.userId)) throw new Error(PREVIEW_NEEDS_ACCOUNT)
  if (await waitlisted(db, who.userId)) throw new Error(PREVIEW_LOCKED)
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
  return {
    id: room.id,
    code: room.code,
    mode: room.mode,
    size: room.size,
    timerSeconds: settings.timerSeconds,
  }
}

/** Whether the request is signed with `secret`, within five minutes of `now`. */
const signed = (request: Request, url: URL, now: Date, secret: string) =>
  validCall(
    secret,
    {
      method: request.method,
      address: url.pathname + url.search,
      time: request.headers.get('x-rooms-time'),
      signature: request.headers.get('x-rooms-signature'),
    },
    now,
  )

/**
 * `/api/rooms/room` (PRD §3.5, §3.8): the service's signed call to fetch a room. An unsigned,
 * wrongly signed or stale call is refused.
 */
export async function roomResponse(db: Db, request: Request, now: Date, secret: string) {
  const url = new URL(request.url)
  if (!signed(request, url, now, secret)) return new Response('Not signed', { status: 401 })
  const id = Number(url.searchParams.get('id'))
  const room = Number.isInteger(id) ? await roomForService(db, id) : null
  return room ? Response.json(room) : new Response('No such room', { status: 404 })
}

/**
 * `/api/rooms/leave`: the service's signed call that a player left a room for good, which frees
 * their seat. (A change to §3.8's list of calls: the service is the one that sees a leave.)
 */
export async function leaveResponse(db: Db, request: Request, now: Date, secret: string) {
  const url = new URL(request.url)
  if (!signed(request, url, now, secret)) return new Response('Not signed', { status: 401 })
  const id = Number(url.searchParams.get('id'))
  const player = url.searchParams.get('user')
  if (!Number.isInteger(id) || !player) return new Response('Bad call', { status: 400 })
  await db.transaction(async (tx) => {
    const [room] = await tx
      .update(rooms)
      .set({ players: sql`array_remove(${rooms.players}, ${player})` })
      .where(and(eq(rooms.id, id), isNull(rooms.closedAt)))
      .returning({ hostId: rooms.hostId, players: rooms.players })
    // the host role passes to the next player in seat order (§3.8)
    if (room && room.hostId === player)
      await tx
        .update(rooms)
        .set({ hostId: room.players[0] ?? null })
        .where(eq(rooms.id, id))
  })
  return new Response(null, { status: 204 })
}

type EntryRow = typeof entries.$inferSelect

/**
 * The entries a room's round may draw from (PRD §3.8). A normal round draws with the tier mix;
 * a category or label round takes any live entry of it; both leave out yesterday's, today's and
 * tomorrow's rounds (OQ9) and are refused with fewer than five left. A past daily round is that
 * day's own five, once the day is past everywhere.
 */
async function candidates(
  db: Db,
  spec: Exclude<RoundSpec, { kind: 'places' }>,
  now: Date,
): Promise<EntryRow[]> {
  if (spec.kind === 'daily') {
    if (!isPastEverywhere(spec.date, now)) throw new Error(NOT_OVER)
    const [round] = await db.select().from(rounds).where(eq(rounds.date, spec.date))
    // a Preview day is not in the archive, so no room plays it either (§3.15)
    if (!round || round.number < 1) throw new Error(NO_PAST_ROUND)
    const own = await db.select().from(entries).where(inArray(entries.id, round.entryIds))
    const byId = new Map(own.map((entry) => [entry.id, entry]))
    return round.entryIds.flatMap((entryId) => byId.get(entryId) ?? [])
  }
  const today = now.toISOString().slice(0, 10)
  const held = await db
    .select({ entryIds: rounds.entryIds })
    .from(rounds)
    .where(and(gte(rounds.date, addDays(today, -1)), lte(rounds.date, addDays(today, 1))))
  const off = new Set(held.flatMap((round) => round.entryIds))
  const live = await db.select().from(entries).where(eq(entries.status, 'live'))
  const pool = live.filter(
    (entry) =>
      !off.has(entry.id) &&
      (spec.kind === 'normal' ||
        (spec.kind === 'category' ? entry.category === spec.slug : entry.label === spec.label)),
  )
  if (pool.length < 5) throw new Error(TOO_FEW)
  return pool
}

/** Five entries drawn at random, no tier mix. */
function draw(pool: EntryRow[], random: () => number) {
  const left = [...pool]
  const five: EntryRow[] = []
  while (five.length < 5 && left.length)
    five.push(left.splice(Math.floor(random() * left.length), 1)[0]!)
  return five
}

/**
 * Five entries for a new game, with their answers (PRD §3.4, §3.8), by the room's round choice.
 * The logo path is the entry's own; the card falls back to the initials when it is not found.
 */
export async function roundForService(
  db: Db,
  id: number,
  now: Date,
  random: () => number,
  map: Geo,
) {
  const [room] = await open(db, id)
  if (!room) return null
  // a places room plays one country, two regions and two cities, picked by core (§3.4, §3.8)
  if (room.roundSpec.kind === 'places') return pickPlaces(await placesSet(db, { map }), random)
  const pool = await candidates(db, room.roundSpec, now)
  const today = now.toISOString().slice(0, 10)
  let picked: EntryRow[]
  if (room.roundSpec.kind === 'normal') {
    const ids = pickRound(today, pool, [], random).entryIds
    const byId = new Map(pool.map((entry) => [entry.id, entry]))
    picked = ids.map((entryId) => byId.get(entryId)!)
  } else picked = room.roundSpec.kind === 'daily' ? pool : draw(pool, random)
  return picked.map((e) => {
    return {
      id: e.id,
      name: e.name,
      initials: e.initials,
      kind: e.kind,
      label: e.label,
      year: e.year,
      tier: e.tier,
      logo: e.kind === 'brand' && !e.logoHidden ? `/api/logo/${e.id}` : null,
      city: e.city,
      lat: e.lat,
      lon: e.lon,
      country: e.country,
      region: e.region,
      originCity: e.originCity,
      originLat: e.originLat,
      originLon: e.originLon,
      originCountry: e.originCountry,
      originRegion: e.originRegion,
    }
  })
}

/** `/api/rooms/round`: the service's signed call for a new game's entries, answers included. */
export async function roundResponse(
  db: Db,
  request: Request,
  now: Date,
  secret: string,
  map: Geo,
  random: () => number = Math.random,
) {
  const url = new URL(request.url)
  if (!signed(request, url, now, secret)) return new Response('Not signed', { status: 401 })
  const id = Number(url.searchParams.get('id'))
  const round = Number.isInteger(id) ? await roundForService(db, id, now, random, map) : null
  return round ? Response.json({ entries: round }) : new Response('No such room', { status: 404 })
}

const standings = z.array(standingRow).min(1).max(12)

/**
 * `/api/rooms/result`: the service's signed post of a finished game's standings (§3.8). The rows
 * are kept in `roomResults`; a player whose account is gone (a guest who signed in as someone
 * else, or a deleted user) is kept with no user.
 */
export async function resultResponse(db: Db, request: Request, now: Date, secret: string) {
  const url = new URL(request.url)
  if (!signed(request, url, now, secret)) return new Response('Not signed', { status: 401 })
  const id = Number(url.searchParams.get('id'))
  let rows: z.infer<typeof standings>
  try {
    rows = standings.parse(JSON.parse(url.searchParams.get('standings') ?? ''))
  } catch {
    return new Response('Bad call', { status: 400 })
  }
  if (!Number.isInteger(id)) return new Response('Bad call', { status: 400 })
  const [room] = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, id))
  if (!room) return new Response('No such room', { status: 404 })
  const known = await db
    .select({ id: user.id })
    .from(user)
    .where(
      inArray(
        user.id,
        rows.map((row) => row.id),
      ),
    )
  const exists = new Set(known.map((row) => row.id))
  await db.insert(roomResults).values(
    rows.map((row) => ({
      roomId: id,
      userId: exists.has(row.id) ? row.id : null,
      nickname: row.nickname,
      total: row.total,
      place: row.place,
    })),
  )
  return new Response(null, { status: 204 })
}

/**
 * `/api/rooms/close`: the service's signed post that a room has been empty for 30 minutes (§3.8).
 * The room's `closedAt` is set, so its code can be used again.
 */
export async function closedResponse(db: Db, request: Request, now: Date, secret: string) {
  const url = new URL(request.url)
  if (!signed(request, url, now, secret)) return new Response('Not signed', { status: 401 })
  const id = Number(url.searchParams.get('id'))
  if (!Number.isInteger(id)) return new Response('Bad call', { status: 400 })
  await db
    .update(rooms)
    .set({ closedAt: now })
    .where(and(eq(rooms.id, id), isNull(rooms.closedAt)))
  return new Response(null, { status: 204 })
}
