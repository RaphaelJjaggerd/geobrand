// The admin actions (PRD §3.9). Every one starts with `requireAdmin`; the
// refusal test walks `adminActions`, so a new action is covered by adding it here.
import { desc, eq } from 'drizzle-orm'

import { auditLog, user } from '~/shared/db/schema'

import { analyticsActions } from './analytics.server'
import { catalogActions } from './catalog.server'
import { clearActions } from './clear.server'
import { contestActions } from './contests.server'
import { csvActions } from './csv.server'
import { goLiveActions } from './golive.server'
import { logoActions } from './logos.server'
import { overviewActions } from './overview.server'
import { paymentActions } from './payments.server'
import { playerActions } from './players.server'
import { reviewActions } from './review.server'
import { roomActions } from './rooms.server'
import { roundsActions } from './rounds.server'
import { settingsActions } from './settings.server'
import { requireAdmin, type AdminCaller, type Db } from './guard.server'

export { audited, requireAdmin, type AdminCaller } from './guard.server'

export const adminActions = {
  ...analyticsActions,
  ...catalogActions,
  ...clearActions,
  ...contestActions,
  ...csvActions,
  ...goLiveActions,
  ...logoActions,
  ...overviewActions,
  ...paymentActions,
  ...playerActions,
  ...reviewActions,
  ...roomActions,
  ...roundsActions,
  ...settingsActions,

  /** Who the signed-in admin is. The admin pages call it before they show anything. */
  async me(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const [row] = await db
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(eq(user.id, caller.userId))
    if (!row) throw new Error('Not allowed')
    return row
  },

  /** The latest changes, newest first. */
  async auditLog(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    const rows = await db
      .select({
        id: auditLog.id,
        admin: user.email,
        action: auditLog.action,
        target: auditLog.target,
        before: auditLog.before,
        after: auditLog.after,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .leftJoin(user, eq(user.id, auditLog.adminId))
      .orderBy(desc(auditLog.id))
      .limit(200)
    // dates cross the boundary as ISO strings
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
  },
}
