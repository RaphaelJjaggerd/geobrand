// Logos (PRD §3.5, D24). The browser only ever gets `/api/logo/<entryId>`; the domain
// stays on the server. Order: the owner's upload, else logo.dev, else nothing.
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { readSettings } from '~/shared/db/settings'
import { secret } from '~/shared/platform/secrets'
import type { Storage } from '~/shared/platform/storage'

import { entries } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>
export type LogoFetch = (url: string, signal: AbortSignal) => Promise<Response>
export type LogoResult = { status: 200; bytes: Uint8Array; contentType: string } | { status: 404 }

const NOT_FOUND = { status: 404 } as const
// the types storage knows; no SVG, which could run script from our origin
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const FETCH_TIMEOUT_MS = 4000

type LogoEntry = Pick<typeof entries.$inferSelect, 'kind' | 'logoHidden'>
/** Can this entry show a logo at all: a brand whose logo is not hidden. */
const mayShowLogo = (entry: LogoEntry | undefined): entry is LogoEntry =>
  !!entry && entry.kind === 'brand' && !entry.logoHidden
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

/** Is the logos flag on? On unless the settings turn it off (PRD §3.9). */
export const logosOn = async (db: Db) => (await readSettings(db)).flags.logos

/** The logo.dev token, when this server has one. Without it only uploads show. */
export const logoDevToken = () => secret('LOGO_DEV_TOKEN')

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
  if (!mayShowLogo(entry)) return null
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
  if (!mayShowLogo(entry)) return NOT_FOUND

  if (entry.logoKey) {
    // a bucket that fails or times out falls through to logo.dev, then to no logo
    const file = await deps.storage.get(entry.logoKey).catch((error: unknown) => {
      console.error(`logo: storage read failed for entry ${entryId}`, error)
      return null
    })
    if (file) return { status: 200, ...file }
  }

  const domain = entry.domain?.trim().toLowerCase()
  if (!deps.token || !domain || !DOMAIN.test(domain)) return NOT_FOUND
  // `fallback=404`: no generated monogram when logo.dev has no logo
  const url = `https://img.logo.dev/${domain}?token=${encodeURIComponent(deps.token)}&format=png&fallback=404`
  try {
    const response = await deps.fetch(url, AbortSignal.timeout(FETCH_TIMEOUT_MS))
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0]!.trim()
    if (!response.ok || !IMAGE_TYPES.includes(contentType)) return NOT_FOUND
    return { status: 200, bytes: new Uint8Array(await response.arrayBuffer()), contentType }
  } catch {
    return NOT_FOUND
  }
}
