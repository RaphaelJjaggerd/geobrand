// Reading the settings row (PRD §3.2): per request, with a short cache that the one
// writer, the Settings screen, clears. There is one app server, so one cache.
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { withDefaults, type Settings } from '~/core/settings'

import { settings } from './schema'

const CACHE_MS = 5000

let cached: { until: number; value: Settings } | undefined
// counts the clears, so a read that began before a save does not cache what it read
let version = 0

export async function readSettings(db: PostgresJsDatabase<Record<string, unknown>>) {
  if (cached && Date.now() < cached.until) return cached.value
  const started = version
  const [row] = await db.select().from(settings)
  const value = withDefaults(row?.json)
  if (started === version) cached = { until: Date.now() + CACHE_MS, value }
  return value
}

export function clearSettingsCache() {
  version += 1
  cached = undefined
}
