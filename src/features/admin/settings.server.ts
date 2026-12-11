// The Settings screen's actions (PRD §3.9). A save applies without a deploy.
import { eq } from 'drizzle-orm'

import { settingsValues, type Settings } from '~/core/settings'
import { settings } from '~/shared/db/schema'
import { clearSettingsCache, readSettings } from '~/shared/db/settings'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'

export const settingsActions = {
  async settings(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    return readSettings(db)
  },

  async saveSettings(db: Db, caller: AdminCaller, input: Settings) {
    requireAdmin(caller)
    const values = settingsValues.parse(input)
    const row = async (tx: Db) => {
      // locked, so a second save waits and logs this one as its "before"
      const [found] = await tx.select().from(settings).where(eq(settings.id, 1)).for('update')
      if (!found) throw new Error('There is no settings row: run the seed')
      return found.json
    }
    await audited(db, caller, {
      action: 'settings.save',
      target: 'settings',
      read: row,
      // the keys the screen does not edit, such as the round 1 date, stay
      write: async (tx) =>
        tx
          .update(settings)
          .set({ json: { ...(await row(tx)), ...values } })
          .where(eq(settings.id, 1)),
    })
    clearSettingsCache()
  },
}
