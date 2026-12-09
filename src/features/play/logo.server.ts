// Logos (PRD §3.5, D24). The browser only ever gets `/api/logo/<entryId>`; the domain
// stays on the server. Order: the owner's upload, else logo.dev, else nothing.
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import type { Storage } from '~/shared/platform/storage'

import { entries, settings } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>
export type LogoFetch = (url: string) => Promise<Response>
export type LogoResult = { status: 200; bytes: Uint8Array; contentType: string } | { status: 404 }

const NOT_FOUND = { status: 404 } as const
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

/** Is the logos flag on? On unless the settings turn it off (PRD §3.9). */
export async function logosOn(db: Db) {
  const [config] = await db.select().from(settings)
  return config?.json.flags?.logos ?? true
}

/** The logo.dev token, when this server has one. Without it only uploads show. */
export const logoDevToken = () => process.env.LOGO_DEV_TOKEN || undefined

/**
 * The logo address for an entry, or null: no logo for athletes, a hidden logo, the flag
 * off, or nothing to show (no upload, and no domain with a logo.dev token to look it up).
 */
export async function logoPath(db: Db, entryId: number, logoDev: boolean) {
  if (!(await logosOn(db))) return null
  const [entry] = await db
    .select({
      kind: entries.kind,
      logoKey: entries.logoKey,
      logoHidden: entries.logoHidden,
      domain: entries.domain,
    })
    .from(entries)
    .where(eq(entries.id, entryId))
  if (!entry || entry.kind !== 'brand' || entry.logoHidden) return null
  const shows = entry.logoKey !== null || (logoDev && !!entry.domain)
  return shows ? `/api/logo/${entryId}` : null
}

/** Serves an entry's logo (the route `/api/logo/<entryId>`). */
export async function serveLogo(
  db: Db,
  deps: { storage: Storage; fetch: LogoFetch; token: string | undefined },
  entryId: number,
): Promise<LogoResult> {
  if (!(await logosOn(db))) return NOT_FOUND
  const [entry] = await db.select().from(entries).where(eq(entries.id, entryId))
  if (!entry || entry.kind !== 'brand' || entry.logoHidden) return NOT_FOUND

  if (entry.logoKey) {
    const file = await deps.storage.get(entry.logoKey)
    if (file) return { status: 200, ...file }
  }

  const domain = entry.domain?.trim().toLowerCase()
  if (!deps.token || !domain || !DOMAIN.test(domain)) return NOT_FOUND
  // `fallback=404`: no generated monogram when logo.dev has no logo
  const url = `https://img.logo.dev/${domain}?token=${encodeURIComponent(deps.token)}&format=png&fallback=404`
  try {
    const response = await deps.fetch(url)
    const contentType = response.headers.get('content-type') ?? ''
    if (!response.ok || !contentType.startsWith('image/')) return NOT_FOUND
    return { status: 200, bytes: new Uint8Array(await response.arrayBuffer()), contentType }
  } catch {
    return NOT_FOUND
  }
}
