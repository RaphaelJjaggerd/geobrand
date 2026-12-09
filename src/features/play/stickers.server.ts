// The home globe's sticker set (PRD §3.5, D21): one set per UTC day, the same for everyone,
// with name and position only. No entry from yesterday's round or any round already made.
// The set is stored on its first call and never changes that day; `fillRounds` keeps every
// round made later away from it (rounds.ts), so no answer ever leaves the set.
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { addDays } from '~/core/dates'

import { entries, homeStickerSets, rounds } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>

const SET_SIZE = 60
// the two easier tiers: a sticker is a hint at the brand's home, so it is not a hard one
const MAX_TIER = 2

/** FNV-1a, so a day and an entry always rank the same way. */
function rank(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

async function setFor(tx: Db, day: string) {
  const [stored] = await tx.select().from(homeStickerSets).where(eq(homeStickerSets.date, day))
  if (stored) return stored.entryIds

  const spoiled = new Set(
    (
      await tx
        .select({ entryIds: rounds.entryIds })
        .from(rounds)
        .where(gte(rounds.date, addDays(day, -1)))
    ).flatMap((round) => round.entryIds),
  )
  const pool = await tx
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.status, 'live'), lte(entries.tier, MAX_TIER)))

  const entryIds = pool
    .filter((entry) => !spoiled.has(entry.id))
    .map((entry) => ({ id: entry.id, key: rank(`${day}:${entry.id}`) }))
    .sort((a, b) => a.key - b.key || a.id - b.id)
    .slice(0, SET_SIZE)
    .map((entry) => entry.id)
  await tx.insert(homeStickerSets).values({ date: day, entryIds })
  return entryIds
}

export async function homeStickers(db: Db, { now }: { now: Date }) {
  const day = now.toISOString().slice(0, 10)
  // a stored set never changes, so most calls read it without taking the lock
  const [stored] = await db.select().from(homeStickerSets).where(eq(homeStickerSets.date, day))
  const entryIds =
    stored?.entryIds ??
    (await db.transaction(async (tx) => {
      // the same lock as `fillRounds`: a round is made before the set or after it, never during
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rounds'))`)
      return setFor(tx, day)
    }))
  if (!entryIds.length) return []

  // read live now: an entry hidden or sent to review after the set was made leaves it
  const live = await db
    .select({ id: entries.id, name: entries.name, lat: entries.lat, lon: entries.lon })
    .from(entries)
    .where(and(inArray(entries.id, entryIds), eq(entries.status, 'live')))
  const byId = new Map(live.map((entry) => [entry.id, entry]))
  return entryIds.flatMap((id) => {
    const entry = byId.get(id)
    return entry ? [{ name: entry.name, lat: entry.lat, lon: entry.lon }] : []
  })
}
