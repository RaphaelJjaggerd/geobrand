// What the waitlist screen says about one player (PRD §3.15). Server only.
import { and, eq, isNull, ne, or, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { notBanned } from '~/shared/db/not-banned'
import { user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'

import { plays } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>
type Caller = { userId: string; now: Date }

/**
 * The player's place on the list: the order of sign-up among accounts with a verified email,
 * not counting guests, banned accounts and admins. Null for an account that is not on it.
 */
export async function waitlistPlace(db: Db, { userId, now }: Caller) {
  const list = db.$with('list').as(
    db
      .select({
        id: user.id,
        place: sql`row_number() over (order by ${user.createdAt}, ${user.id})`
          .mapWith(Number)
          .as('place'),
      })
      .from(user)
      .where(
        and(
          eq(user.emailVerified, true),
          or(isNull(user.isAnonymous), eq(user.isAnonymous, false)),
          or(isNull(user.role), ne(user.role, 'admin')),
          notBanned(now),
        ),
      ),
  )
  const [mine] = await db
    .with(list)
    .select({ place: list.place })
    .from(list)
    .where(eq(list.id, userId))
  return mine?.place ?? null
}

/**
 * The score of the player's one game, their place and the go-live instant. An account that
 * played several preview days before the one-game rule gets the first game it finished; a
 * game left unfinished scores what was locked in.
 */
export async function waitlistStatus(db: Db, caller: Caller) {
  const [game] = await db
    .select({ score: plays.total })
    .from(plays)
    .where(and(eq(plays.userId, caller.userId), eq(plays.mode, 'daily')))
    // Postgres puts the unfinished (null) last
    .orderBy(plays.finishedAt, plays.startedAt)
    .limit(1)
  return {
    score: game?.score ?? null,
    place: await waitlistPlace(db, caller),
    goLiveAt: (await readSettings(db)).goLiveAt ?? null,
  }
}
