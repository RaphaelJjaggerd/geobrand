// The rounds step of the nightly job (PRD §3.10).
import { eq, gte, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { addDays, daysBetween } from '../../core/dates.ts'
import { pickRound } from '../../core/picking.ts'
import { entries, homeStickerSets, rounds, settings } from './schema.ts'

const DAYS_AHEAD = 14
const MIX = [1, 1, 2, 2, 3]
const MAX_ATHLETES = 2

/**
 * An entry's tier or kind can change after a round took it (admin edit), so a kept
 * entry stays only if it still fits the 1, 1, 2, 2, 3 mix and the athlete cap.
 */
function keepFitting<T extends { tier: number; kind: string }>(slots: (T | undefined)[]) {
  const room = [...MIX]
  let athletes = 0
  return slots.map((entry) => {
    if (!entry) return undefined
    const at = room.indexOf(entry.tier)
    const athlete = entry.kind === 'athlete'
    if (at < 0 || (athlete && athletes >= MAX_ATHLETES)) return undefined
    room.splice(at, 1)
    if (athlete) athletes++
    return entry
  })
}

/**
 * Makes the rounds from yesterday to 14 days ahead exist, then replaces entries
 * that are no longer live in unlocked rounds dated after tomorrow. Days are UTC.
 */
export async function fillRounds(
  db: PostgresJsDatabase<Record<string, unknown>>,
  now: Date,
  random: () => number = Math.random,
) {
  await db.transaction(async (tx) => {
    // one run at a time, so two never pick around each other
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rounds'))`)
    const [config] = await tx.select().from(settings)
    if (!config) return // not seeded yet

    const all = await tx
      .select({ id: entries.id, tier: entries.tier, kind: entries.kind, status: entries.status })
      .from(entries)
      .orderBy(entries.id)
    const live = all.filter((e) => e.status === 'live')
    const liveById = new Map(live.map((e) => [e.id, e]))
    const made = await tx.select().from(rounds).orderBy(rounds.date)

    const today = now.toISOString().slice(0, 10)
    // Entries on the home globe's stickers since yesterday are not picked: the set is fixed
    // for its day, so a round that took one later would give its answer away (D21, OQ13).
    const onStickers = new Set(
      (
        await tx
          .select({ entryIds: homeStickerSets.entryIds })
          .from(homeStickerSets)
          .where(gte(homeStickerSets.date, addDays(today, -1)))
      ).flatMap((set) => set.entryIds),
    )
    const pickable = live.filter((e) => !onStickers.has(e.id))
    for (let offset = -1; offset <= DAYS_AHEAD; offset++) {
      const date = addDays(today, offset)
      if (made.some((round) => round.date === date)) continue
      const number = daysBetween(config.json.round1Date, date) + 1
      const [round] = await tx
        .insert(rounds)
        .values({ date, number, source: 'auto', ...pickRound(date, pickable, made, random) })
        .returning()
      made.push(round!)
    }

    const tomorrow = addDays(today, 1)
    for (const round of made) {
      if (round.locked || round.date <= tomorrow) continue
      const slots = keepFitting(round.entryIds.map((id) => liveById.get(id)))
      if (slots.every((slot) => slot !== undefined)) continue
      const others = made.filter((other) => other !== round)
      const picked = pickRound(round.date, pickable, others, random, slots)
      await tx.update(rounds).set(picked).where(eq(rounds.id, round.id))
      Object.assign(round, picked)
    }
  })
}
