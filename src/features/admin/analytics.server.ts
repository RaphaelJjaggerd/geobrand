// The Analytics screen's numbers (PRD §3.9), counted when asked, for one kind of play.
// Days are UTC, as in `dailyStats` (§3.4).
import { and, asc, count, desc, eq, isNotNull, sql } from 'drizzle-orm'

import { addDays } from '~/core/dates'
import type { PlayMode } from '~/core/play-mode'
import { inRightRegion } from '~/core/scoring'
import { entries, guesses, plays, rounds } from '~/shared/db/schema'

import { requireAdmin, type AdminCaller, type Db } from './guard.server'
import { dashboard } from './dashboard.server'
import { DEFAULT_MODE, DEFAULT_RANGE, type Range } from './inputs'

const LISTED = 10
/** Guests idle this long are deleted (§3.6), so older first plays would flatter the return. */
const RETURN_WINDOW_DAYS = 90

/**
 * Entries by the share of guesses that found the country, then the region. Read from the
 * guesses of the chosen mode as asked, since the nightly `entryStats` hold every mode at once.
 */
async function entriesRanked(db: Db, mode: PlayMode, best: boolean) {
  const rows = await db
    .select({
      entry: entries,
      matchedAnswer: guesses.matchedAnswer,
      kmOff: guesses.kmOff,
      pinCountry: guesses.pinCountry,
      pinRegion: guesses.pinRegion,
      points: guesses.points,
    })
    .from(guesses)
    .innerJoin(plays, eq(plays.id, guesses.playId))
    .innerJoin(entries, eq(entries.id, guesses.entryId))
    .where(and(eq(plays.mode, mode), isNotNull(guesses.guessedAt)))
  const tally = new Map<
    number,
    { id: number; name: string; country: string; guesses: number; found: number; inRegion: number }
  >()
  for (const { entry, points, ...guess } of rows) {
    const t = tally.get(entry.id) ?? {
      id: entry.id,
      name: entry.name,
      country: entry.country,
      guesses: 0,
      found: 0,
      inRegion: 0,
    }
    t.guesses += 1
    // only a pin in the right country scores; the region is counted among those
    if (points! > 0) {
      t.found += 1
      if (inRightRegion(entry, guess)) t.inRegion += 1
    }
    tally.set(entry.id, t)
  }
  const sign = best ? -1 : 1
  return [...tally.values()]
    .map(({ found, inRegion, ...t }) => ({
      ...t,
      countryPct: Math.round((100 * found) / t.guesses),
      regionPct: Math.round((100 * inRegion) / t.guesses),
    }))
    .sort(
      (x, y) =>
        sign * (x.countryPct - y.countryPct) ||
        sign * (x.regionPct - y.regionPct) ||
        y.guesses - x.guesses ||
        x.id - y.id,
    )
    .slice(0, LISTED)
}

/** Each country of entries, the best known first. Only a pin in the right country scores. */
function countriesKnown(db: Db, mode: PlayMode) {
  const share = sql`100.0 * count(*) filter (where ${guesses.points} > 0) / count(*)`
  return db
    .select({
      country: entries.country,
      guesses: count(),
      countryPct: sql`round(${share})`.mapWith(Number),
    })
    .from(guesses)
    .innerJoin(plays, eq(plays.id, guesses.playId))
    .innerJoin(entries, eq(entries.id, guesses.entryId))
    .where(and(eq(plays.mode, mode), isNotNull(guesses.guessedAt)))
    .groupBy(entries.country)
    .orderBy(desc(share), desc(count()), entries.country)
}

/** Rounds by the average of their finished plays of the chosen mode. */
function roundsRanked(db: Db, mode: PlayMode, order: typeof asc) {
  const average = sql`avg(${plays.total})`
  return db
    .select({
      number: rounds.number,
      date: rounds.date,
      finished: count(),
      averageScore: sql`round(${average})`.mapWith(Number),
    })
    .from(plays)
    .innerJoin(rounds, eq(rounds.id, plays.roundId))
    .where(and(eq(plays.mode, mode), isNotNull(plays.finishedAt)))
    .groupBy(rounds.id)
    .orderBy(order(average), desc(rounds.number))
    .limit(LISTED)
}

/** Players by the country they played from (null: not known). */
function playerCountries(db: Db, mode: PlayMode) {
  const players = sql`count(distinct ${plays.userId})`.mapWith(Number)
  return db
    .select({ country: plays.ipCountry, players })
    .from(plays)
    .where(and(isNotNull(plays.userId), eq(plays.mode, mode)))
    .groupBy(plays.ipCountry)
    .orderBy(desc(players), sql`${plays.ipCountry} asc nulls last`)
}

/**
 * Of the players whose day 1 (or 7) after their first play is over, how many played on
 * that day. Only plays of the chosen mode count, the first play included.
 */
async function returns(db: Db, today: string, mode: PlayMode) {
  const rows = await db.execute<{ day: number; players: number; returned: number }>(sql`
    with played as (
      select distinct user_id, (started_at at time zone 'UTC')::date as day
      from plays
      where user_id is not null and mode = ${mode}
    ), firsts as (
      select user_id, min(day) as first from played group by user_id
    )
    select n.day, count(f.user_id)::int as players, count(p.user_id)::int as returned
    from (values (1), (7)) as n(day)
    left join firsts f
      on f.first >= ${addDays(today, -RETURN_WINDOW_DAYS)}::date
      and f.first + n.day < ${today}::date
    left join played p on p.user_id = f.user_id and p.day = f.first + n.day
    group by n.day
    order by n.day
  `)
  return [...rows]
}

export const analyticsActions = {
  async analytics(
    db: Db,
    caller: AdminCaller,
    mode: PlayMode = DEFAULT_MODE,
    days: Range = DEFAULT_RANGE,
  ) {
    requireAdmin(caller)
    return {
      mode,
      dashboard: await dashboard(db, caller.now, days),
      mostRight: await entriesRanked(db, mode, true),
      mostWrong: await entriesRanked(db, mode, false),
      countries: await countriesKnown(db, mode),
      easiestRounds: await roundsRanked(db, mode, desc),
      hardestRounds: await roundsRanked(db, mode, asc),
      playerCountries: await playerCountries(db, mode),
      returns: await returns(db, caller.now.toISOString().slice(0, 10), mode),
    }
  },
}
