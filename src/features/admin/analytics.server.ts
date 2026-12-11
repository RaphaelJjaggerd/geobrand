// The Analytics screen's numbers (PRD §3.9). The entry lists read the nightly
// `entryStats`; the rest is counted when asked. Days are UTC, as in `dailyStats` (§3.4).
import { and, asc, count, desc, eq, isNotNull, sql } from 'drizzle-orm'

import { addDays } from '~/core/dates'
import { entries, entryStats, guesses, plays, rounds } from '~/shared/db/schema'

import { requireAdmin, type AdminCaller, type Db } from './guard.server'

const LISTED = 10
/** Guests idle this long are deleted (§3.6), so older first plays would flatter the return. */
const RETURN_WINDOW_DAYS = 90

/** Entries by the share of guesses that found the country, then the region. */
function entriesRanked(db: Db, order: typeof asc) {
  return db
    .select({
      id: entries.id,
      name: entries.name,
      country: entries.country,
      guesses: entryStats.plays,
      countryPct: entryStats.countryPct,
      regionPct: entryStats.regionPct,
    })
    .from(entryStats)
    .innerJoin(entries, eq(entries.id, entryStats.entryId))
    .orderBy(
      order(entryStats.countryPct),
      order(entryStats.regionPct),
      desc(entryStats.plays),
      entries.id,
    )
    .limit(LISTED)
}

/** Each country of entries, the best known first. Only a pin in the right country scores. */
function countriesKnown(db: Db) {
  const share = sql`100.0 * count(*) filter (where ${guesses.points} > 0) / count(*)`
  return db
    .select({
      country: entries.country,
      guesses: count(),
      countryPct: sql`round(${share})`.mapWith(Number),
    })
    .from(guesses)
    .innerJoin(entries, eq(entries.id, guesses.entryId))
    .where(isNotNull(guesses.guessedAt))
    .groupBy(entries.country)
    .orderBy(desc(share), desc(count()), entries.country)
}

/** Rounds by the average of their finished daily plays; a replay is not a first look. */
function roundsRanked(db: Db, order: typeof asc) {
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
    .where(and(eq(plays.mode, 'daily'), isNotNull(plays.finishedAt)))
    .groupBy(rounds.id)
    .orderBy(order(average), desc(rounds.number))
    .limit(LISTED)
}

/** Players by the country they played from (null: not known). */
function playerCountries(db: Db) {
  const players = sql`count(distinct ${plays.userId})`.mapWith(Number)
  return db
    .select({ country: plays.ipCountry, players })
    .from(plays)
    .where(isNotNull(plays.userId))
    .groupBy(plays.ipCountry)
    .orderBy(desc(players), sql`${plays.ipCountry} asc nulls last`)
}

/**
 * Of the players whose day 1 (or 7) after their first play is over, how many played on
 * that day.
 */
async function returns(db: Db, today: string) {
  const rows = await db.execute<{ day: number; players: number; returned: number }>(sql`
    with played as (
      select distinct user_id, (started_at at time zone 'UTC')::date as day
      from plays
      where user_id is not null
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
  async analytics(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    return {
      mostRight: await entriesRanked(db, desc),
      mostWrong: await entriesRanked(db, asc),
      countries: await countriesKnown(db),
      easiestRounds: await roundsRanked(db, desc),
      hardestRounds: await roundsRanked(db, asc),
      playerCountries: await playerCountries(db),
      returns: await returns(db, caller.now.toISOString().slice(0, 10)),
    }
  },
}
