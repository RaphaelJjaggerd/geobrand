// The caller's own numbers (PRD §3.4) and today's leaderboard (§3.5). Server only.
import { and, eq, inArray, isNotNull, lte, or, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { addDays, isLocalDate } from '~/core/dates'
import { inRightRegion } from '~/core/scoring'
import { notBanned } from '~/shared/db/not-banned'
import { entries, guesses, plays, rounds, user } from '~/shared/db/schema'

import { statsInput } from './inputs'

type Db = PostgresJsDatabase<Record<string, unknown>>

const BARS = 7
const BOARD = 50

/**
 * Consecutive days ending today, or yesterday while today is still to play. A player who
 * has travelled west may have played what is now tomorrow.
 */
function streakOf(days: Set<string>, today: string) {
  let day = [1, 0, -1].map((n) => addDays(today, n)).find((d) => days.has(d))
  let streak = 0
  for (; day && days.has(day); day = addDays(day, -1)) streak++
  return streak
}

export async function myStats(
  db: Db,
  { userId, now }: { userId: string; now: Date },
  input: unknown,
) {
  const { date } = statsInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')

  const [who] = await db.select({ guest: user.isAnonymous }).from(user).where(eq(user.id, userId))
  const finished = await db
    .select({
      id: plays.id,
      mode: plays.mode,
      total: plays.total,
      clientDate: plays.clientDate,
      roundNumber: rounds.number,
    })
    .from(plays)
    .innerJoin(rounds, eq(rounds.id, plays.roundId))
    .where(
      and(
        eq(plays.userId, userId),
        inArray(plays.mode, ['daily', 'archive']),
        isNotNull(plays.finishedAt),
      ),
    )
    .orderBy(plays.finishedAt)

  // one play counts for a round: the daily one, else the first finished
  const counted = finished.filter(
    (play) =>
      play ===
      (finished.find((p) => p.roundNumber === play.roundNumber && p.mode === 'daily') ??
        finished.find((p) => p.roundNumber === play.roundNumber)),
  )
  const daily = finished.filter((play) => play.mode === 'daily')

  const guessed = counted.length
    ? await db
        .select({ guess: guesses, entry: entries })
        .from(guesses)
        .innerJoin(entries, eq(entries.id, guesses.entryId))
        .where(
          inArray(
            guesses.playId,
            counted.map((play) => play.id),
          ),
        )
    : []
  const right = guessed.filter(({ guess, entry }) => inRightRegion(entry, guess)).length

  return {
    streak: who?.guest ? null : streakOf(new Set(daily.map((play) => play.clientDate)), date),
    best: counted.length ? Math.max(...counted.map((play) => play.total)) : null,
    played: counted.length,
    regionPct: guessed.length ? Math.round((100 * right) / guessed.length) : null,
    last: counted.slice(-BARS).map(({ roundNumber, total }) => ({ roundNumber, total })),
  }
}

/**
 * The finished daily rounds of `date`, accounts only and nobody banned, highest first and
 * the earlier finish first among equals: the top 50, and the caller's own row wherever it is.
 */
export async function leaderboard(
  db: Db,
  { userId, now }: { userId: string; now: Date },
  input: unknown,
) {
  const { date } = statsInput.parse(input)
  if (!isLocalDate(date, now)) throw new Error('That date is not today anywhere')

  const ranked = db
    .select({
      userId: plays.userId,
      nickname: user.nickname,
      total: plays.total,
      rank: sql<number>`row_number() over (order by ${plays.total} desc, ${plays.finishedAt}, ${plays.id})`
        .mapWith(Number)
        .as('rank'),
    })
    .from(plays)
    .innerJoin(rounds, eq(rounds.id, plays.roundId))
    .innerJoin(user, eq(user.id, plays.userId))
    .where(
      and(
        eq(rounds.date, date),
        eq(plays.mode, 'daily'),
        isNotNull(plays.finishedAt),
        eq(user.isAnonymous, false),
        notBanned(now),
      ),
    )
    .as('ranked')
  const found = await db
    .select()
    .from(ranked)
    .where(or(lte(ranked.rank, BOARD), eq(ranked.userId, userId)))
    .orderBy(ranked.rank)

  const rows = found.map((row) => ({
    rank: row.rank,
    nickname: row.nickname ?? 'Player',
    total: row.total,
    you: row.userId === userId,
  }))
  const own = rows.find((row) => row.you) ?? null

  // whether playing today's round would put the caller on the board
  const [who] = await db.select({ guest: user.isAnonymous }).from(user).where(eq(user.id, userId))
  const [done] = await db
    .select({ id: plays.id })
    .from(plays)
    .innerJoin(rounds, eq(rounds.id, plays.roundId))
    .where(
      and(
        eq(plays.userId, userId),
        eq(rounds.date, date),
        eq(plays.mode, 'daily'),
        isNotNull(plays.finishedAt),
      ),
    )

  return { top: rows.filter((row) => row.rank <= BOARD), own, toPlay: !who?.guest && !done }
}
