/**
 * Blanks the ban reason in a user's `player.ban` and `player.unban` audit rows before the
 * account is deleted, so the privacy text ("with your name removed") stays true: an admin
 * may have typed the player's name there. The same goes for the reason in a `contest.disqualify`
 * row, which is found by the player in its before and after. The rows keep the action, the
 * target and the time.
 */
import { sql } from 'drizzle-orm'

import { db } from '~/shared/db/client'
import { auditLog } from '~/shared/db/schema'

type Db = ReturnType<typeof db>

export async function scrubBanReason(database: Db, userId: string) {
  await database.execute(sql`
    update ${auditLog}
    set before = case when before ? 'banReason' then jsonb_set(before, '{banReason}', 'null') else before end,
        after = case when after ? 'banReason' then jsonb_set(after, '{banReason}', 'null') else after end
    where target = ${`user ${userId}`} and action in ('player.ban', 'player.unban')`)
  await database.execute(sql`
    update ${auditLog}
    set before = case when before ? 'reason' then jsonb_set(before, '{reason}', 'null') else before end,
        after = case when after ? 'reason' then jsonb_set(after, '{reason}', 'null') else after end
    where action = 'contest.disqualify'
      and (before ->> 'userId' = ${userId} or after ->> 'userId' = ${userId})`)
}
