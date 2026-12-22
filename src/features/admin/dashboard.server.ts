// The Analytics dashboard's numbers (PRD §3.9): headline figures with their change against the
// range before, daily players and plays, breakdown panels, and who is playing now. Counted from
// plays, users and payments when asked; every kind of play counts. Days are UTC, as in `dailyStats`.
import { and, count, countDistinct, desc, gte, isNotNull, isNull, lt, sql } from 'drizzle-orm'

import { addDays } from '~/core/dates'
import { onTheList } from '~/shared/db/on-the-list'
import { isPlusBuy } from '~/shared/db/plus-buy'
import { contestMembers, contests, guesses, payments, plays, user } from '~/shared/db/schema'

import type { Db } from './guard.server'
import type { Range } from './inputs'

/** A player counts as in a round now when their open play had a guess shown or filled this recently. */
const NOW_WINDOW_MINUTES = 10
const PANEL_ROWS = 8

const startOf = (day: string) => new Date(`${day}T00:00:00Z`)

const inRange = (from: Date, to: Date) =>
  and(isNotNull(plays.userId), gte(plays.startedAt, from), lt(plays.startedAt, to))

/** Plays, players and the rest over [from, to): the numbers that have a change against the range before. */
async function figures(db: Db, from: Date, to: Date) {
  const [start, end] = [from.toISOString(), to.toISOString()]
  const [played] = await db
    .select({ plays: count(), players: countDistinct(plays.userId) })
    .from(plays)
    .where(inRange(from, to))
  // a player is new when their first play ever is in the range, returning when it was before it
  const [split] = await db.execute<{ fresh: number; returning: number }>(sql`
    select count(*) filter (where first >= ${start}::timestamptz and first < ${end}::timestamptz)::int as fresh,
           count(*) filter (where first < ${start}::timestamptz)::int as returning
    from (
      select user_id, min(started_at) as first from plays
      where user_id is not null group by user_id
    ) firsts
    where user_id in (
      select user_id from plays
      where user_id is not null and started_at >= ${start}::timestamptz and started_at < ${end}::timestamptz
    )
  `)
  // the nightly rollup's rule for a buy (renewals and refunds are not starts); a hand grant is not one either
  const [plus] = await db
    .select({ n: count() })
    .from(payments)
    .where(
      and(
        sql`${payments.provider} <> 'admin'`,
        gte(payments.createdAt, from),
        lt(payments.createdAt, to),
        isPlusBuy,
      ),
    )
  const players = played!.players
  return {
    players,
    plays: played!.plays,
    newPlayers: split!.fresh,
    // a share, in whole percent; null with nobody to share between
    returningShare: players ? Math.round((100 * split!.returning) / players) : null,
    plusStarts: plus!.n,
  }
}

type Figures = Awaited<ReturnType<typeof figures>>

/** The change in whole percent from the range before; null when there was nothing to compare with. */
const change = (now: number | null, before: number | null) =>
  now === null || before === null || before === 0
    ? null
    : Math.round((100 * (now - before)) / before)

/** Players or plays of each day in the range, a zero for a day with none. */
async function perDay(db: Db, days: string[], from: Date, to: Date) {
  const day = sql<string>`to_char(${plays.startedAt} at time zone 'UTC', 'YYYY-MM-DD')`
  const rows = await db
    .select({ day, players: countDistinct(plays.userId), plays: count() })
    .from(plays)
    .where(inRange(from, to))
    .groupBy(day)
  const byDay = new Map(rows.map((row) => [row.day, row]))
  return days.map((date) => ({
    date,
    players: byDay.get(date)?.players ?? 0,
    plays: byDay.get(date)?.plays ?? 0,
  }))
}

/** A panel's rows: a name, a count and the count as a share of the largest, for the bar. */
function panel<T extends { count: number }>(rows: T[]) {
  const top = Math.max(1, ...rows.map((row) => row.count))
  return rows.slice(0, PANEL_ROWS).map((row) => ({ ...row, share: row.count / top }))
}

async function countries(db: Db, from: Date, to: Date) {
  const players = countDistinct(plays.userId)
  const rows = await db
    .select({ code: plays.ipCountry, count: players })
    .from(plays)
    .where(inRange(from, to))
    .groupBy(plays.ipCountry)
    .orderBy(desc(players), sql`${plays.ipCountry} asc nulls last`)
  return panel(rows)
}

async function devices(db: Db, from: Date, to: Date) {
  const players = countDistinct(plays.userId)
  const rows = await db
    .select({ device: plays.device, count: players })
    .from(plays)
    .where(inRange(from, to))
    .groupBy(plays.device)
    .orderBy(desc(players), sql`${plays.device} asc nulls last`)
  return panel(rows)
}

async function modes(db: Db, from: Date, to: Date) {
  const rows = await db
    .select({ mode: plays.mode, count: count() })
    .from(plays)
    .where(inRange(from, to))
    .groupBy(plays.mode)
    .orderBy(desc(count()), plays.mode)
  return panel(rows)
}

/** Contests by the players who joined them in the range. */
async function contestJoins(db: Db, from: Date, to: Date) {
  const joined = count()
  const rows = await db
    .select({ id: contests.id, name: contests.partnerName, count: joined })
    .from(contestMembers)
    .innerJoin(contests, sql`${contests.id} = ${contestMembers.contestId}`)
    .where(and(gte(contestMembers.joinedAt, from), lt(contestMembers.joinedAt, to)))
    .groupBy(contests.id)
    .orderBy(desc(joined), contests.id)
  return panel(rows)
}

/**
 * What each promoter link brought (§3.15): accounts signed up and on the list, and plays of
 * every kind. The plays with and without a ref add up to the Plays headline. "No ref" last.
 */
async function promoters(db: Db, now: Date, from: Date, to: Date) {
  const signUps = await db
    .select({ ref: user.ref, n: count() })
    .from(user)
    .where(and(onTheList(now), gte(user.createdAt, from), lt(user.createdAt, to)))
    .groupBy(user.ref)
  const played = await db
    .select({ ref: plays.ref, n: count() })
    .from(plays)
    .where(inRange(from, to))
    .groupBy(plays.ref)
  const byRef = new Map<string | null, { ref: string | null; signUps: number; plays: number }>()
  const row = (ref: string | null) => {
    const found = byRef.get(ref) ?? { ref, signUps: 0, plays: 0 }
    byRef.set(ref, found)
    return found
  }
  row(null)
  for (const { ref, n } of signUps) row(ref).signUps = n
  for (const { ref, n } of played) row(ref).plays = n
  return [...byRef.values()].sort(
    (x, y) =>
      Number(x.ref === null) - Number(y.ref === null) ||
      y.signUps - x.signUps ||
      y.plays - x.plays ||
      x.ref!.localeCompare(y.ref!),
  )
}

/** Players with a round open that moved a moment ago. */
async function playingNow(db: Db, now: Date) {
  const since = new Date(now.getTime() - NOW_WINDOW_MINUTES * 60_000)
  const [row] = await db
    .select({ n: countDistinct(plays.userId) })
    .from(plays)
    .innerJoin(guesses, sql`${guesses.playId} = ${plays.id}`)
    .where(
      and(
        isNull(plays.finishedAt),
        isNotNull(plays.userId),
        sql`greatest(${guesses.shownAt}, coalesce(${guesses.guessedAt}, ${guesses.shownAt})) >= ${since.toISOString()}::timestamptz`,
        sql`greatest(${guesses.shownAt}, coalesce(${guesses.guessedAt}, ${guesses.shownAt})) <= ${now.toISOString()}::timestamptz`,
      ),
    )
  return row!.n
}

const HEADLINES: { key: keyof Figures; name: string }[] = [
  { key: 'players', name: 'Players' },
  { key: 'plays', name: 'Plays' },
  { key: 'newPlayers', name: 'New players' },
  { key: 'returningShare', name: 'Returning share' },
  { key: 'plusStarts', name: 'Plus starts' },
]

/** The dashboard for the `days` UTC days ending today, against the `days` before them. */
export async function dashboard(db: Db, now: Date, days: Range) {
  const today = now.toISOString().slice(0, 10)
  const first = addDays(today, 1 - days)
  const from = startOf(first)
  const to = startOf(addDays(today, 1))
  const before = await figures(db, startOf(addDays(first, -days)), from)
  const current = await figures(db, from, to)
  const range = Array.from({ length: days }, (_, i) => addDays(first, i))
  return {
    days,
    from: first,
    to: today,
    headlines: HEADLINES.map(({ key, name }) => ({
      key,
      name,
      value: current[key],
      before: before[key],
      // a share moves in points, the rest in percent
      change:
        key === 'returningShare' && current[key] !== null && before[key] !== null
          ? current[key] - before[key]
          : change(current[key], before[key]),
    })),
    daily: await perDay(db, range, from, to),
    countries: await countries(db, from, to),
    devices: await devices(db, from, to),
    modes: await modes(db, from, to),
    contests: await contestJoins(db, from, to),
    promoters: await promoters(db, now, from, to),
    playingNow: await playingNow(db, now),
  }
}
