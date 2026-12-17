// The public contest page and joining it (PRD §3.15). Server only.
import { and, asc, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { countryName } from '~/core/countries'
import { capitalZone } from '~/core/country-zones'
import { dateInZone, isPastIn } from '~/core/dates'
import { contestMembers, contests, guesses, plays, rounds, user } from '~/shared/db/schema'
import { notBanned } from '~/shared/db/not-banned'

import {
  CONTEST_ENDED,
  CONTEST_NOT_FOUND,
  JOIN_BANNED,
  JOIN_NEEDS_ACCOUNT,
  JOIN_NEEDS_VERIFIED,
  JOIN_WRONG_COUNTRY,
} from './inputs'

type Db = PostgresJsDatabase<Record<string, unknown>>
/** Who is asking: null when there is no session at all. */
type Who = { userId: string; now: Date } | null

const byCode = async (db: Db, code: string) => {
  const [row] = await db.select().from(contests).where(eq(contests.code, code.trim().toUpperCase()))
  return row
}

const memberOf = async (db: Db, contestId: number, userId: string) =>
  (
    await db
      .select({ id: contestMembers.id })
      .from(contestMembers)
      .where(and(eq(contestMembers.contestId, contestId), eq(contestMembers.userId, userId)))
  ).length > 0

// The contest day is the contest country's local date (PRD §3.15); a country with several
// zones uses its capital's. A contest has ended when its last day is over there.
const ended = (row: { country: string; lastDay: string }, now: Date) =>
  isPastIn(row.lastDay, capitalZone(row.country), now)

/** The contests whose last day has not ended, soonest ending first: what the landing page lists. */
export async function runningContests(db: Db, now: Date) {
  // a day is over in no zone before UTC-12's date, so this keeps every contest that may still run
  const rows = await db
    .select()
    .from(contests)
    .where(gte(contests.lastDay, dateInZone(new Date(now.getTime() - 86_400_000), 'UTC')))
    .orderBy(contests.lastDay, contests.id)
  return rows
    .filter((row) => !ended(row, now))
    .map((row) => ({
      code: row.code,
      partnerName: row.partnerName,
      prize: row.prize,
      city: row.city,
      countryName: countryName(row.country) ?? row.country,
      lastDay: row.lastDay,
    }))
}

/** What anyone may read about a contest, and whether the asker is in it. Null for no such code. */
export async function contestPage(db: Db, who: Who, code: string, now: Date) {
  const row = await byCode(db, code)
  if (!row) return null
  return {
    code: row.code,
    id: row.id,
    partnerName: row.partnerName,
    prize: row.prize,
    country: row.country,
    countryName: countryName(row.country) ?? row.country,
    city: row.city,
    firstDay: row.firstDay,
    lastDay: row.lastDay,
    winnersPerDay: row.winnersPerDay,
    claimDays: row.claimDays,
    terms: row.terms,
    hasLogo: row.logoKey !== null,
    ended: ended(row, now),
    member: who ? await memberOf(db, row.id, who.userId) : false,
    board: await contestBoard(db, row, who?.userId ?? null, now),
  }
}

/** Joins the caller to the contest; a second join changes nothing. Refusals are thrown. */
export async function joinContest(
  db: Db,
  who: { userId: string; now: Date },
  code: string,
  country: string | null,
) {
  const row = await byCode(db, code)
  if (!row) throw new Error(CONTEST_NOT_FOUND)
  if (ended(row, who.now)) throw new Error(CONTEST_ENDED)

  const [account] = await db.select().from(user).where(eq(user.id, who.userId))
  if (!account || account.isAnonymous) throw new Error(JOIN_NEEDS_ACCOUNT)
  const banned = account.banned && (!account.banExpires || account.banExpires > who.now)
  if (banned) throw new Error(JOIN_BANNED)
  if (!account.emailVerified) throw new Error(JOIN_NEEDS_VERIFIED)
  if (country !== row.country) {
    throw new Error(`${JOIN_WRONG_COUNTRY} ${countryName(row.country) ?? row.country}`)
  }

  await db
    .insert(contestMembers)
    .values({ contestId: row.id, userId: who.userId })
    .onConflictDoNothing()
  return { member: true }
}

const BOARD = 50

/**
 * The contest day's board (PRD §3.15): today in the contest country, or the last day once it is
 * over; null before the first day. It holds the members' finished daily plays of that round date
 * that started after they joined. An entry hinted beyond the free hint (the lowest hinted index
 * is the free one) counts 0 here; the daily score is untouched. Disqualified and banned players
 * are left off; equal totals go to the earlier finish.
 */
export async function contestBoard(
  db: Db,
  row: { id: number; country: string; firstDay: string; lastDay: string },
  userId: string | null,
  now: Date,
) {
  const today = dateInZone(now, capitalZone(row.country))
  const date = today > row.lastDay ? row.lastDay : today
  if (date < row.firstDay) return null

  const counted = db
    .select({
      playId: guesses.playId,
      total: sql<number>`sum(case
        when ${guesses.hinted} and ${guesses.idx} > (
          select min(g2.idx) from guesses g2 where g2.play_id = ${guesses.playId} and g2.hinted)
        then 0 else coalesce(${guesses.points}, 0) end)`
        .mapWith(Number)
        .as('counted'),
    })
    .from(guesses)
    .groupBy(guesses.playId)
    .as('counted_plays')

  const ranked = db
    .select({
      userId: plays.userId,
      nickname: user.nickname,
      total: counted.total,
      rank: sql<number>`row_number() over (order by ${counted.total} desc, ${plays.finishedAt}, ${plays.id})`
        .mapWith(Number)
        .as('rank'),
    })
    .from(plays)
    .innerJoin(rounds, eq(rounds.id, plays.roundId))
    .innerJoin(
      contestMembers,
      and(eq(contestMembers.userId, plays.userId), eq(contestMembers.contestId, row.id)),
    )
    .innerJoin(user, eq(user.id, plays.userId))
    .innerJoin(counted, eq(counted.playId, plays.id))
    .where(
      and(
        eq(rounds.date, date),
        eq(plays.mode, 'daily'),
        isNotNull(plays.finishedAt),
        gte(plays.startedAt, contestMembers.joinedAt),
        isNull(contestMembers.disqualifiedAt),
        sql`coalesce(${user.isAnonymous}, false) = false`,
        notBanned(now),
      ),
    )
    .as('ranked')

  const found = await db.select().from(ranked).orderBy(asc(ranked.rank))
  const rows = found.map((r) => ({
    rank: r.rank,
    nickname: r.nickname ?? 'Player',
    total: r.total,
    you: r.userId === userId,
  }))
  return {
    date,
    top: rows.filter((r) => r.rank <= BOARD),
    own: rows.find((r) => r.you && r.rank > BOARD) ?? null,
  }
}
