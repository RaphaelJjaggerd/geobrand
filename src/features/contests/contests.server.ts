// The public contest page and joining it (PRD §3.15). Server only.
import { and, desc, eq, gte, isNull, lte } from 'drizzle-orm'

import { countryName } from '~/core/countries'
import { capitalZone } from '~/core/country-zones'
import { dateInZone, isPastIn, longDate } from '~/core/dates'
import {
  contestMembers,
  contestWinners,
  contests,
  guesses,
  plays,
  rounds,
  user,
} from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'

import {
  CONTEST_ENDED,
  CONTEST_NOT_FOUND,
  CONTEST_NOT_OPEN,
  JOIN_BANNED,
  JOIN_NEEDS_ACCOUNT,
  JOIN_NEEDS_VERIFIED,
  JOIN_WRONG_COUNTRY,
  hintWarningInput,
} from './inputs'
import { rankedDay, type Db } from './ranking.server'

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

// Challenges open at launch (§3.15). While the preview is on, this is the line that says when
// one starts: the go-live date in Kenya, or its own first day when that is later. Null once live.
async function startsLine(db: Db, firstDay: string) {
  const { preview, goLiveAt } = await readSettings(db)
  if (!preview) return null
  if (!goLiveAt) return 'Starts at launch'
  const launch = dateInZone(new Date(goLiveAt), capitalZone('KE'))
  return `Starts ${longDate(launch > firstDay ? launch : firstDay)}`
}

const summary = async (db: Db, row: typeof contests.$inferSelect) => ({
  starts: await startsLine(db, row.firstDay),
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
  return Promise.all((await runningRows(db, now)).map((row) => summary(db, row)))
}

/** What anyone may read about a contest, and whether the asker is in it. Null for no such code. */
export async function contestPage(db: Db, who: Who, code: string, now: Date) {
  const row = await byCode(db, code)
  if (!row) return null
  const starts = await startsLine(db, row.firstDay)
  return {
    starts,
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
    // a challenge that has not started has no board
    board: starts ? null : await contestBoard(db, row, who?.userId ?? null, now),
    myPrize: who ? await prizeOf(db, row.id, who.userId) : null,
  }
}

/** The prize the admin entered for this player, read for no one else. Null when none. */
async function prizeOf(db: Db, contestId: number, userId: string) {
  const [row] = await db
    .select({ prize: contestWinners.prize, day: contestWinners.day, place: contestWinners.place })
    .from(contestWinners)
    .where(and(eq(contestWinners.contestId, contestId), eq(contestWinners.userId, userId)))
  return row?.prize ? { prize: row.prize, day: row.day, place: row.place } : null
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
  if ((await readSettings(db)).preview) throw new Error(CONTEST_NOT_OPEN)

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

  const found = await rankedDay(db, row, date, now)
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
    const info = await summary(db, row)
    const board = info.starts ? null : await contestBoard(db, row, who.userId, who.now)
    return { ...info, ended: ended(row, who.now), board, place: board?.place ?? null }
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
