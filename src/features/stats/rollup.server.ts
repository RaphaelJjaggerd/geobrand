// The nightly numbers (PRD §3.10): each entry's, over every guess, and those of the UTC
// day that just ended. A second run changes nothing. `jobs.ts` reads this file, so no
// `~/` imports.
import { and, eq, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { addDays } from '../../core/dates.ts'
import { withDefaults } from '../../core/settings.ts'
import { inRightRegion } from '../../core/scoring.ts'
import {
  dailyStats,
  entries,
  entryStats,
  guesses,
  payments,
  plays,
  settings,
  user,
} from '../../shared/db/schema.ts'

type Db = PostgresJsDatabase<Record<string, unknown>>

const percent = (part: number, of: number) => Math.round((100 * part) / of)

async function rollUpEntries(db: Db, now: Date) {
  const guessed = await db
    .selectDistinct({ id: guesses.entryId })
    .from(guesses)
    .where(isNotNull(guesses.guessedAt))

  // one entry at a time, so every guess ever made is not held at once
  for (const { id } of guessed) {
    const [entry] = await db.select().from(entries).where(eq(entries.id, id))
    const rows = await db
      .select()
      .from(guesses)
      .where(and(eq(guesses.entryId, id), isNotNull(guesses.guessedAt)))
      // the same order each run, so the average comes out the same to the last digit
      .orderBy(guesses.id)
    // only a pin in the right country scores; the region is counted among those, since
    // the entry may have moved since the guess
    const inCountry = rows.filter((row) => row.points! > 0)
    const inRegion = inCountry.filter((row) => inRightRegion(entry!, row))
    const km = rows.flatMap((row) => row.kmOff ?? [])
    const found = {
      plays: rows.length,
      countryPct: percent(inCountry.length, rows.length),
      regionPct: percent(inRegion.length, rows.length),
      avgKm: km.length ? km.reduce((sum, d) => sum + d, 0) / km.length : null,
    }
    await db
      .insert(entryStats)
      .values({ entryId: id, ...found, updatedAt: now })
      .onConflictDoUpdate({
        target: entryStats.entryId,
        set: { ...found, updatedAt: now },
        // `updatedAt` moves only when a number does
        setWhere: sql`(${entryStats.plays}, ${entryStats.countryPct}, ${entryStats.regionPct}, ${entryStats.avgKm})
          is distinct from (excluded.plays, excluded.country_pct, excluded.region_pct, excluded.avg_km)`,
      })
  }
}

async function rollUpDay(db: Db, date: string) {
  const from = new Date(`${date}T00:00:00Z`)
  const to = new Date(`${addDays(date, 1)}T00:00:00Z`)

  const [played] = await db
    .select({
      plays: sql`count(*)`.mapWith(Number),
      finished: sql`count(${plays.finishedAt})`.mapWith(Number),
      players: sql`count(distinct ${plays.userId})`.mapWith(Number),
      // a places total is whatever the browser said (§3.5)
      avgScore: sql<
        number | null
      >`round(avg(${plays.total}) filter (where ${plays.finishedAt} is not null and ${plays.mode} <> 'places'))`.mapWith(
        Number,
      ),
    })
    .from(plays)
    .where(and(gte(plays.startedAt, from), lt(plays.startedAt, to)))

  const firstPlays = db
    .select({ userId: plays.userId })
    .from(plays)
    .where(isNotNull(plays.userId))
    .groupBy(plays.userId)
    .having(
      sql`min(${plays.startedAt}) >= ${from.toISOString()} and min(${plays.startedAt}) < ${to.toISOString()}`,
    )
    .as('first_plays')
  const newPlayers = await db.$count(firstPlays)
  const signups = await db.$count(
    user,
    and(
      or(isNull(user.isAnonymous), eq(user.isAnonymous, false)),
      gte(user.createdAt, from),
      lt(user.createdAt, to),
    ),
  )

  // Plus buys and revenue, in US cents: other currencies at the rate in settings now, since
  // the rollup runs just after the day ends. A currency with no rate counts as a buy, not as money.
  const [row] = await db.select().from(settings)
  const rates = withDefaults(row?.json).exchangeRates as Record<string, number | undefined>
  const paid = await db
    .select({ amount: payments.amount, currency: payments.currency })
    .from(payments)
    .where(
      and(eq(payments.status, 'paid'), gte(payments.createdAt, from), lt(payments.createdAt, to)),
    )
    .orderBy(payments.id)
  const revenue = paid.reduce(
    (sum, { amount, currency }) =>
      sum + Math.round(amount * (currency === 'USD' ? 1 : (rates[currency] ?? 0))),
    0,
  )
  // A buy is the first payment of its Plus; a renewal is a later payment on the same entitlement.
  const plusBuys = await db.$count(
    payments,
    and(
      eq(payments.status, 'paid'),
      gte(payments.createdAt, from),
      lt(payments.createdAt, to),
      sql`not exists (select 1 from payments earlier where earlier.entitlement_id = ${payments.entitlementId} and earlier.id < ${payments.id})`,
    ),
  )
  const found = { ...played!, newPlayers, signups, plusBuys, revenue }
  await db
    .insert(dailyStats)
    .values({ date, ...found })
    .onConflictDoUpdate({ target: dailyStats.date, set: found })
}

export async function rollUp(db: Db, now: Date) {
  await rollUpEntries(db, now)
  await rollUpDay(db, addDays(now.toISOString().slice(0, 10), -1))
}
