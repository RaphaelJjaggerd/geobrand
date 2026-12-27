// Clear test data (card 11.0f): before real players arrive, the admin wipes the test accounts and
// everything played or joined. Only in the preview; entries, rounds, settings, contests and the
// change log stay, and so do payments, which are the books (§3.3).
import { and, eq, sql } from 'drizzle-orm'

import { withDefaults } from '~/core/settings'
import { beforeAccountDelete } from '~/features/account'
import {
  auditLog,
  contestDays,
  contestMembers,
  contestWinners,
  dailyStats,
  entitlements,
  entryStats,
  plays,
  roomResults,
  settings,
  user,
} from '~/shared/db/schema'

import { requireAdmin, type AdminCaller, type Db } from './guard.server'
import { clearTestDataInput } from './inputs'

const notAdmin = sql`${user.role} is distinct from 'admin'`

/** Refuses once the site is live. `lock` holds go-live off until the transaction ends. */
async function mustBePreview(db: Db, lock = false) {
  const query = db.select().from(settings).where(eq(settings.id, 1))
  const [row] = lock ? await query.for('update') : await query
  if (!withDefaults(row?.json).preview) throw new Error('The site is live: test data stays')
}

/**
 * The accounts `beforeAccountDelete` has something to do for: a paid Plus, or a ban or
 * disqualification reason on record. Not every account: there is one for every guest.
 */
function needCleanup(db: Db) {
  const paid = sql`select ${entitlements.userId} from ${entitlements}
    where ${entitlements.provider} <> 'admin' and ${entitlements.subscriptionEndedAt} is null`
  const named = sql`select substr(${auditLog.target}, 6) from ${auditLog}
      where ${auditLog.action} in ('player.ban', 'player.unban')
    union select ${auditLog.after} ->> 'userId' from ${auditLog}
      where ${auditLog.action} = 'contest.disqualify'`
  return db
    .select({ id: user.id })
    .from(user)
    .where(and(notAdmin, sql`${user.id} in (${paid} union ${named})`))
}

export const clearActions = {
  async clearTestData(db: Db, caller: AdminCaller, input: { confirm: 'CLEAR' }) {
    requireAdmin(caller)
    clearTestDataInput.parse(input)
    // checked before anything is touched, and again under the lock
    await mustBePreview(db)
    // as for one deleted account: a subscription is cancelled and ban reasons are blanked
    for (const { id } of await needCleanup(db)) await beforeAccountDelete(id)

    return db.transaction(async (tx) => {
      await mustBePreview(tx, true)
      // every play, the admin's and those left by deleted accounts too; guesses go with them
      const played = await tx.delete(plays).returning({ id: plays.id })
      const results = await tx.delete(roomResults).returning({ id: roomResults.id })
      const winners = await tx.delete(contestWinners).returning({ id: contestWinners.id })
      // or a day settled in testing would never be settled again
      await tx.delete(contestDays)
      const joins = await tx.delete(contestMembers).returning({ id: contestMembers.id })
      await tx.delete(entryStats)
      await tx.delete(dailyStats)
      // the foreign keys take the rest of what hangs off an account (§3.3)
      const accounts = await tx.delete(user).where(notAdmin).returning({ id: user.id })
      const counts = {
        accounts: accounts.length,
        plays: played.length,
        roomResults: results.length,
        contestJoins: joins.length,
        contestWinners: winners.length,
      }
      await tx.insert(auditLog).values({
        adminId: caller.userId,
        action: 'testdata.clear',
        target: 'test data',
        after: counts,
      })
      return counts
    })
  },
}
