// The Rounds calendar (PRD §3.9): the next 60 days, and audited swap, lock and regenerate.
import { eq, gte, sql } from 'drizzle-orm'

import { addDays, daysBetween } from '~/core/dates'
import { MAX_ATHLETES, MIX, NO_REPEAT_DAYS, pickRound } from '~/core/picking'
import { entries, homeStickerSets, rounds, settings } from '~/shared/db/schema'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { roundDay, roundLock, roundSwap } from './inputs'

/** Days the calendar shows, from today (UTC). */
export const CALENDAR_DAYS = 60

const dayOf = (now: Date) => now.toISOString().slice(0, 10)

/** A round dated today + 1 (UTC) or earlier is read-only: players may be in it. */
const readOnly = (date: string, now: Date) => date <= addDays(dayOf(now), 1)

function checkEditable(date: string, now: Date) {
  const today = dayOf(now)
  if (readOnly(date, now)) throw new Error('A round dated tomorrow or earlier cannot be changed')
  if (date >= addDays(today, CALENDAR_DAYS)) {
    throw new Error(`Only the next ${CALENDAR_DAYS} days can be changed`)
  }
}

/** The ids of a round that sit within 180 days of another round holding them. */
const repeatedIds = (
  date: string,
  entryIds: number[],
  others: { date: string; entryIds: number[] }[],
) =>
  entryIds.filter((id) =>
    others.some(
      (o) => o.entryIds.includes(id) && Math.abs(daysBetween(o.date, date)) < NO_REPEAT_DAYS,
    ),
  )

type Lite = { id: number; name: string; tier: number; kind: string; status: string }

/** What is wrong with a round, in words for the calendar (PRD §3.9). */
function warningsFor(
  round: { date: string; entryIds: number[]; locked: boolean },
  held: Map<number, Lite>,
  others: { date: string; entryIds: number[] }[],
) {
  const warnings: string[] = []
  const list = round.entryIds.map((id) => held.get(id))
  const known = list.filter((e): e is Lite => e !== undefined)

  const tiers = known.map((e) => e.tier).sort()
  if (known.length !== MIX.length || tiers.join() !== [...MIX].join()) {
    warnings.push('Tier mix is not 1, 1, 2, 2, 3')
  }
  if (known.filter((e) => e.kind === 'athlete').length > MAX_ATHLETES) {
    warnings.push(`More than ${MAX_ATHLETES} athletes`)
  }
  const repeated = new Set(repeatedIds(round.date, round.entryIds, others))
  const repeats = known.filter((e) => repeated.has(e.id))
  if (repeats.length > 0) {
    warnings.push(`Repeats within ${NO_REPEAT_DAYS} days: ${repeats.map((e) => e.name).join(', ')}`)
  }
  if (round.locked) {
    const bad = known.filter((e) => e.status !== 'live')
    if (bad.length > 0) {
      warnings.push(
        `Locked day holds a ${bad[0]!.status} entry: ${bad.map((e) => e.name).join(', ')}`,
      )
    }
  }
  return warnings
}

/** The pool for a pick made by hand: live, and not on a sticker set since yesterday (D21, OQ13). */
async function pickable(tx: Db, today: string) {
  const onStickers = new Set(
    (
      await tx
        .select({ entryIds: homeStickerSets.entryIds })
        .from(homeStickerSets)
        .where(gte(homeStickerSets.date, addDays(today, -1)))
    ).flatMap((set) => set.entryIds),
  )
  const live = await tx
    .select({ id: entries.id, tier: entries.tier, kind: entries.kind })
    .from(entries)
    .where(eq(entries.status, 'live'))
    .orderBy(entries.id)
  return live.filter((e) => !onStickers.has(e.id))
}

const roundOn = async (tx: Db, date: string) =>
  (await tx.select().from(rounds).where(eq(rounds.date, date)))[0]

/** The state of one day for the audit log. */
const stateOn = (date: string) => async (tx: Db) => {
  const round = await roundOn(tx, date)
  return round
    ? {
        entryIds: round.entryIds,
        locked: round.locked,
        flagged: round.flagged,
        source: round.source,
      }
    : null
}

/** One advisory lock with the nightly rounds step, so a hand change and a fill never overlap. */
const lock = (tx: Db) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('rounds'))`)

/**
 * Writes a round for `date` from a pick: makes the row when the day has none (a lock or
 * regenerate on a day past the filled 14), else changes it. Returns nothing.
 */
async function put(
  tx: Db,
  date: string,
  values: { entryIds: number[]; flagged: boolean; locked?: boolean },
) {
  const [config] = await tx.select().from(settings)
  if (!config) throw new Error('Not seeded yet')
  const number = daysBetween(config.json.round1Date, date) + 1
  await tx
    .insert(rounds)
    .values({ date, number, source: 'manual', ...values })
    .onConflictDoUpdate({ target: rounds.date, set: { source: 'manual', ...values } })
}

export const roundsActions = {
  /** The next 60 days from today (UTC): each day's five, its warnings and whether it is read-only. */
  async rounds(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const today = dayOf(caller.now)
    const made = await db.select().from(rounds).orderBy(rounds.date)
    const names = new Map<number, Lite>(
      (
        await db
          .select({
            id: entries.id,
            name: entries.name,
            tier: entries.tier,
            kind: entries.kind,
            status: entries.status,
          })
          .from(entries)
      ).map((e) => [e.id, e]),
    )
    const byDate = new Map(made.map((r) => [r.date, r]))
    return Array.from({ length: CALENDAR_DAYS }, (_, offset) => {
      const date = addDays(today, offset)
      const round = byDate.get(date)
      return {
        date,
        number: round?.number ?? null,
        locked: round?.locked ?? false,
        flagged: round?.flagged ?? false,
        source: round?.source ?? null,
        readOnly: readOnly(date, caller.now),
        entries: (round?.entryIds ?? []).map((id) => names.get(id) ?? null),
        warnings: round
          ? warningsFor(
              round,
              names,
              made.filter((other) => other.date !== date),
            )
          : [],
      }
    })
  },

  /** Puts entry `entryId` in place `idx` of the day's round. The five stay five; the mix may break and warns. */
  async swapEntry(
    db: Db,
    caller: AdminCaller,
    input: { date: string; idx: number; entryId: number },
  ) {
    requireAdmin(caller)
    const { date, idx, entryId } = roundSwap.parse(input)
    checkEditable(date, caller.now)
    return audited(db, caller, {
      action: 'round.swap',
      target: `round ${date}`,
      read: stateOn(date),
      write: async (tx) => {
        await lock(tx)
        const round = await roundOn(tx, date)
        if (round?.entryIds.includes(entryId)) throw new Error('That entry is already in the round')
        const pool = await pickable(tx, dayOf(caller.now))
        const chosen = pool.find((e) => e.id === entryId)
        if (!chosen) {
          throw new Error('That entry is not live, or is on the home globe, so it cannot be used')
        }
        const others = await tx
          .select()
          .from(rounds)
          .where(sql`${rounds.date} <> ${date}`)
        if (!round) {
          // a day with no round yet: the entry takes its place, the other four are picked around it
          const slots = Array.from(MIX, (_, at) => (at === idx ? chosen : undefined))
          await put(tx, date, pickRound(date, pool, others, Math.random, slots))
          return
        }
        const entryIds = round.entryIds.map((id, at) => (at === idx ? entryId : id))
        await tx
          .update(rounds)
          .set({
            entryIds,
            source: 'manual',
            flagged: repeatedIds(date, entryIds, others).length > 0,
          })
          .where(eq(rounds.id, round.id))
      },
    })
  },

  /** Locks or unlocks a day. Locking a day with no round yet makes it, picked like any other. */
  async lockRound(db: Db, caller: AdminCaller, input: { date: string; locked: boolean }) {
    requireAdmin(caller)
    const { date, locked } = roundLock.parse(input)
    checkEditable(date, caller.now)
    return audited(db, caller, {
      action: locked ? 'round.lock' : 'round.unlock',
      target: `round ${date}`,
      read: stateOn(date),
      write: async (tx) => {
        await lock(tx)
        const round = await roundOn(tx, date)
        if (round) {
          await tx.update(rounds).set({ locked }).where(eq(rounds.id, round.id))
        } else if (locked) {
          const others = await tx.select().from(rounds)
          const picked = pickRound(date, await pickable(tx, dayOf(caller.now)), others, Math.random)
          await put(tx, date, { ...picked, locked: true })
        }
      },
    })
  },

  /** Picks the day's five again. A locked day is left alone (no change, no audit row). */
  async regenerateRound(db: Db, caller: AdminCaller, input: { date: string }) {
    requireAdmin(caller)
    const { date } = roundDay.parse(input)
    checkEditable(date, caller.now)
    if ((await roundOn(db, date))?.locked) return { regenerated: false }
    await audited(db, caller, {
      action: 'round.regenerate',
      target: `round ${date}`,
      read: stateOn(date),
      write: async (tx) => {
        await lock(tx)
        if ((await roundOn(tx, date))?.locked) return
        const others = await tx
          .select()
          .from(rounds)
          .where(sql`${rounds.date} <> ${date}`)
        const picked = pickRound(date, await pickable(tx, dayOf(caller.now)), others, Math.random)
        await put(tx, date, picked)
      },
    })
    return { regenerated: true }
  },
}
