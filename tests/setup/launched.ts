// The settings row for a test. The preview is on by default, so a test of the launched game has
// to store this first, and remove it after: the row is shared by every integration file.
import { DEFAULT_SETTINGS, type Settings } from '~/core/settings'
import type { createDb } from '~/shared/db/client'
import { settings } from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'

type Db = ReturnType<typeof createDb>

export async function storeSettings(db: Db, extra: Partial<Settings>) {
  const json = { ...DEFAULT_SETTINGS, ...extra }
  await db.insert(settings).values({ id: 1, json }).onConflictDoUpdate({
    target: settings.id,
    set: { json },
  })
  clearSettingsCache()
}

export const launched = (db: Db) => storeSettings(db, { preview: false })

export async function removeSettings(db: Db) {
  await db.delete(settings)
  clearSettingsCache()
}
