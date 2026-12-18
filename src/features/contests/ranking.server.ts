// One contest day's ranking (PRD §3.15), shared by the board and the winners job. The job is
// bundled by Nitro, so this file has no `~/` imports. Server only.
import { and, asc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { PgDatabase } from 'drizzle-orm/pg-core'
import type { PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js'

import { notBanned } from '../../shared/db/not-banned.ts'
import { contestMembers, guesses, plays, rounds, user } from '../../shared/db/schema.ts'

/** A database or a transaction of it. */
export type Db = PgDatabase<PostgresJsQueryResultHKT, Record<string, unknown>>

/** Every ranked row of one contest day, best first; the rules are `contestBoard`'s. */
export async function rankedDay(db: Db, row: { id: number }, date: string, now: Date) {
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
    // only the plays of this day's round
    .where(
      inArray(
        guesses.playId,
        db
          .select({ id: plays.id })
          .from(plays)
          .innerJoin(rounds, eq(rounds.id, plays.roundId))
          .where(eq(rounds.date, date)),
      ),
    )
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

  return db.select().from(ranked).orderBy(asc(ranked.rank))
}
