/**
 * Blanks the ban reason in a user's `player.ban` and `player.unban` audit rows before the
 * account is deleted, so the privacy text ("with your name removed") stays true: an admin
 * may have typed the player's name there. The rows keep the action, the target and the time.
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
}
