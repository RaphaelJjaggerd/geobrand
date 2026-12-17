// The public contest page and joining it (PRD §3.15). Server only.
import { and, eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { countryName } from '~/core/countries'
import { isPastEverywhere } from '~/core/dates'
import { contestMembers, contests, user } from '~/shared/db/schema'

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

// The contest day is the contest country's; its time zone is 9.5's. Until then a contest has
// ended when its last day is past everywhere.
const ended = (lastDay: string, now: Date) => isPastEverywhere(lastDay, now)

/** The contests whose last day has not ended, soonest ending first: what the landing page lists. */
export async function runningContests(db: Db, now: Date) {
  const rows = await db.select().from(contests).orderBy(contests.lastDay, contests.id)
  return rows
    .filter((row) => !ended(row.lastDay, now))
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
    ended: ended(row.lastDay, now),
    member: who ? await memberOf(db, row.id, who.userId) : false,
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
  if (ended(row.lastDay, who.now)) throw new Error(CONTEST_ENDED)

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
