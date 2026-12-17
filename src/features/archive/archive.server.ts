// The past rounds and what the caller scored on them (PRD §3.5). Server only.
import { and, desc, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { isLocalDate, isPastEverywhere } from '~/core/dates'
import { needsPlus } from '~/core/plus'
import { hasPlus } from '~/shared/db/plus'
import { plays, rounds } from '~/shared/db/schema'

import { archiveInput } from './inputs'

type Db = PostgresJsDatabase<Record<string, unknown>>

const PAGE = 30

/**
 * The rounds before the caller's local date, newest first, 30 at a time: `older` is the
 * `before` of the next page, null on the last. The score is that of the caller's first
 * finished play of the round, the daily one if there is one.
 */
export async function listArchive(
  db: Db,
  { userId, now }: { userId: string; now: Date },
  input: unknown,
) {
  const { date: today, before } = archiveInput.parse(input)
  if (!isLocalDate(today, now)) throw new Error('That date is not today anywhere')
  const end = before && before < today ? before : today
  // one more than a page, to know whether there is another
  const found = await db
    .select({ id: rounds.id, date: rounds.date, number: rounds.number })
    .from(rounds)
    // numbered below 1 is a Preview day (§3.15)
    .where(and(lt(rounds.date, end), gte(rounds.number, 1)))
    .orderBy(desc(rounds.date))
    .limit(PAGE + 1)
  const page = found.slice(0, PAGE)

  const finished = page.length
    ? await db
        .select({ roundId: plays.roundId, mode: plays.mode, total: plays.total })
        .from(plays)
        .where(
          and(
            eq(plays.userId, userId),
            inArray(
              plays.roundId,
              page.map((round) => round.id),
            ),
            inArray(plays.mode, ['daily', 'archive']),
            isNotNull(plays.finishedAt),
          ),
        )
        .orderBy(plays.finishedAt, plays.id)
    : []
  const plus = await hasPlus(db, userId, now)

  return {
    plus,
    rounds: page.map(({ id, date, number }) => {
      const mine = finished.filter((play) => play.roundId === id)
      const counted = mine.find((play) => play.mode === 'daily') ?? mine[0]
      return {
        date,
        number,
        score: counted?.total ?? null,
        locked: !plus && needsPlus(date, today),
        waiting: !isPastEverywhere(date, now),
      }
    }),
    older: found.length > PAGE ? page.at(-1)!.date : null,
  }
}
