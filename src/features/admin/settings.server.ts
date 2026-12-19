// The Settings screen's actions (PRD §3.9). A save applies without a deploy.
import { eq, sql } from 'drizzle-orm'

import { settingsValues, type Settings } from '~/core/settings'
import { rounds, settings } from '~/shared/db/schema'
import { clearSettingsCache, readSettings } from '~/shared/db/settings'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'

export const settingsActions = {
  async settings(db: Db, caller: AdminCaller) {
    requireAdmin(caller)
    return readSettings(db)
  },

  async saveSettings(db: Db, caller: AdminCaller, input: Settings) {
    requireAdmin(caller)
    // the preview is not Admin's to change: only going live turns it off, and nothing turns it on
    const values: Partial<Settings> & Pick<Settings, 'round1Date'> = settingsValues.parse(input)
    delete values.preview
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
      write: async (tx) => {
        // one lock with the nightly rounds step, so a fill never numbers from the old date
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rounds'))`)
        await tx
          .update(settings)
          .set({
            json: {
              ...(await row(tx)),
              ...values,
              goLiveAt: values.goLiveAt,
              goLiveSignups: values.goLiveSignups,
            }, // left empty, they are cleared
          })
          .where(eq(settings.id, 1))
        // each round's number counts from the Round 1 date, so a moved date renumbers them all
        await tx
          .update(rounds)
          .set({ number: sql`(${rounds.date} - ${values.round1Date}::date) + 1` })
      },
    })
    clearSettingsCache()
  },
}
