// The home globe's sticker set (PRD §3.5, D21): one set per UTC day, the same for everyone,
// with name and position only. No entry from yesterday's round or any round already made.
import { and, eq, gte, lte } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { addDays } from '~/core/dates'

import { entries, rounds } from './schema'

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

export async function homeStickers(db: Db, { now }: { now: Date }) {
  const day = now.toISOString().slice(0, 10)
  const spoiled = new Set(
    (
      await db
        .select({ entryIds: rounds.entryIds })
        .from(rounds)
        .where(gte(rounds.date, addDays(day, -1)))
    ).flatMap((round) => round.entryIds),
  )
  const pool = await db
    .select({ id: entries.id, name: entries.name, lat: entries.lat, lon: entries.lon })
    .from(entries)
    .where(and(eq(entries.status, 'live'), lte(entries.tier, MAX_TIER)))

  return pool
    .filter((entry) => !spoiled.has(entry.id))
    .map((entry) => ({ entry, key: rank(`${day}:${entry.id}`) }))
    .sort((a, b) => a.key - b.key || a.entry.id - b.entry.id)
    .slice(0, SET_SIZE)
    .map(({ entry }) => ({ name: entry.name, lat: entry.lat, lon: entry.lon }))
}
