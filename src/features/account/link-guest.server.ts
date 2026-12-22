import { and, eq, inArray, sql } from 'drizzle-orm'

import { db } from '~/shared/db/client'
import { dailyUsage, guesses, plays, reports, roomResults, rooms, user } from '~/shared/db/schema'

/**
 * Moves what a guest did to the account they signed in to (PRD §3.6). Where both have a
 * daily play of the same round, or a report on the same entry, the account's row stays.
 * `dailyUsage` is added together. Room results move over, and an open room that holds the
 * guest in a seat holds the account there instead (so a rejoin takes the same seat); where the
 * account already sits in that room the guest's seat is dropped.
 */
export async function linkGuest(guestId: string, accountId: string) {
  await db().transaction(async (tx) => {
    const playedRounds = tx
      .select({ roundId: plays.roundId })
      .from(plays)
      .where(and(eq(plays.userId, accountId), eq(plays.mode, 'daily')))
    // its guesses go with it
    await tx
      .delete(plays)
      .where(
        and(
          eq(plays.userId, guestId),
          eq(plays.mode, 'daily'),
          inArray(plays.roundId, playedRounds),
        ),
      )
    // a play made before the guest had a ref takes the account's (§3.15)
    await tx
      .update(plays)
      .set({
        userId: accountId,
        ref: sql`coalesce(${plays.ref}, (select ${user.ref} from ${user} where ${user.id} = ${accountId}))`,
      })
      .where(eq(plays.userId, guestId))
    await tx.update(guesses).set({ userId: accountId }).where(eq(guesses.userId, guestId))

    const reportedEntries = tx
      .select({ entryId: reports.entryId })
      .from(reports)
      .where(eq(reports.userId, accountId))
    await tx
      .delete(reports)
      .where(and(eq(reports.userId, guestId), inArray(reports.entryId, reportedEntries)))
    await tx.update(reports).set({ userId: accountId }).where(eq(reports.userId, guestId))

    await tx.update(roomResults).set({ userId: accountId }).where(eq(roomResults.userId, guestId))
    await tx
      .update(rooms)
      .set({
        players: sql`(select coalesce(array_agg(p order by ord), '{}') from (
          select distinct on (p) p, ord from unnest(array_replace(${rooms.players}, ${guestId}, ${accountId}))
          with ordinality as t(p, ord) order by p, ord) as kept)`,
      })
      .where(sql`${guestId} = any(${rooms.players})`)

    // the guest's day counts are added to the account's; a day only the guest has moves over
    await tx.execute(sql`
      insert into daily_usage (user_id, date, practice_rounds, ad_hints)
      select ${accountId}, date, practice_rounds, ad_hints from daily_usage where user_id = ${guestId}
      on conflict (user_id, date) do update set
        practice_rounds = daily_usage.practice_rounds + excluded.practice_rounds,
        ad_hints = daily_usage.ad_hints + excluded.ad_hints`)
    await tx.delete(dailyUsage).where(eq(dailyUsage.userId, guestId))
  })
}
