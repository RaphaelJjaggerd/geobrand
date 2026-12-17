// The public contest page and joining it (PRD §3.15). Server only.
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, sql } from 'drizzle-orm'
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
  hintWarningInput,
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

const summary = (row: typeof contests.$inferSelect) => ({
  code: row.code,
  partnerName: row.partnerName,
  prize: row.prize,
  city: row.city,
  countryName: countryName(row.country) ?? row.country,
  lastDay: row.lastDay,
})

/** The contests whose last day has not ended, soonest ending first, as full rows. */
async function runningRows(db: Db, now: Date) {
  // a day is over in no zone before UTC-12's date, so this keeps every contest that may still run
  const rows = await db
    .select()
    .from(contests)
    .where(gte(contests.lastDay, dateInZone(new Date(now.getTime() - 86_400_000), 'UTC')))
    .orderBy(contests.lastDay, contests.id)
  return rows.filter((row) => !ended(row, now))
}

/** The contests whose last day has not ended, soonest ending first: what the landing page lists. */
export async function runningContests(db: Db, now: Date) {
  return (await runningRows(db, now)).map(summary)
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
      // an ad hint always counts 0; the free hint is the lowest-index hint that is not an ad's
      total: sql<number>`sum(case
        when ${guesses.hinted} and (${guesses.adGrantedAt} is not null or ${guesses.idx} > (
          select min(g2.idx) from guesses g2
          where g2.play_id = ${guesses.playId} and g2.hinted and g2.ad_granted_at is null))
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
    // the asker's place on this board, null when they are not on it
    place: rows.find((r) => r.you)?.rank ?? null,
  }
}

/**
 * The contests the caller is in (newest first, each with today's board and their place on it) and
 * the running ones in `country` they are not in (PRD §3.15 player views).
 */
export async function myContests(
  db: Db,
  who: { userId: string; now: Date },
  country: string | null,
) {
  const own = await db
    .select({ row: contests })
    .from(contestMembers)
    .innerJoin(contests, eq(contests.id, contestMembers.contestId))
    .where(eq(contestMembers.userId, who.userId))
    .orderBy(desc(contests.lastDay), contests.id)
  const withBoard = async (row: typeof contests.$inferSelect) => {
    const board = await contestBoard(db, row, who.userId, who.now)
    return { ...summary(row), ended: ended(row, who.now), board, place: board?.place ?? null }
  }
  const ids = new Set(own.map((o) => o.row.id))
  const open = country
    ? (await runningRows(db, who.now)).filter((row) => row.country === country && !ids.has(row.id))
    : []
  return {
    mine: await Promise.all(own.map((o) => withBoard(o.row))),
    open: await Promise.all(open.map(withBoard)),
  }
}

/**
 * The contests a hint on this entry would count 0 in, by partner name (§3.15): the caller's own
 * daily play, a member who joined before it started and is not disqualified, the round's date
 * inside the contest, and a hint already taken that is not an ad's (the free one). Empty when
 * the entry already has its hint.
 */
export async function hintWarning(db: Db, who: { userId: string }, input: unknown) {
  const { playId, idx } = hintWarningInput.parse(input)
  const [play] = await db
    .select()
    .from(plays)
    .where(and(eq(plays.id, playId), eq(plays.userId, who.userId)))
  if (!play || play.mode !== 'daily' || !play.roundId) return { contests: [] as string[] }
  const rows = await db.select().from(guesses).where(eq(guesses.playId, playId))
  const row = rows.find((r) => r.idx === idx)
  if (!row || row.hinted || !rows.some((r) => r.hinted && !r.adGrantedAt)) {
    return { contests: [] as string[] }
  }
  const [round] = await db.select().from(rounds).where(eq(rounds.id, play.roundId))
  if (!round) return { contests: [] as string[] }
  const found = await db
    .select({ name: contests.partnerName })
    .from(contestMembers)
    .innerJoin(contests, eq(contests.id, contestMembers.contestId))
    .where(
      and(
        eq(contestMembers.userId, who.userId),
        isNull(contestMembers.disqualifiedAt),
        lte(contestMembers.joinedAt, play.startedAt),
        lte(contests.firstDay, round.date),
        gte(contests.lastDay, round.date),
      ),
    )
    .orderBy(contests.partnerName)
  return { contests: found.map((f) => f.name) }
}
