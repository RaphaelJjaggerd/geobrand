// Logo changes (PRD §3.9, D24): upload, remove, and the per-entry "hide logo" switch.
import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'

import { entries } from '~/shared/db/schema'
import { extensionOf, storage, type Storage } from '~/shared/platform/storage'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import { LOGO_MAX_BYTES, logoHidden, logoRemove, logoUpload } from './inputs'

// the first bytes of each type the editor accepts: a file must be what it says it is
const SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  'image/png': (b) => [0x89, 0x50, 0x4e, 0x47].every((v, i) => b[i] === v),
  'image/jpeg': (b) => [0xff, 0xd8, 0xff].every((v, i) => b[i] === v),
  'image/webp': (b) =>
    [0x52, 0x49, 0x46, 0x46].every((v, i) => b[i] === v) &&
    [0x57, 0x45, 0x42, 0x50].every((v, i) => b[8 + i] === v),
}

/** The uploaded file's bytes and the extension to store it under; refuses a wrong file. */
export function readLogo(contentType: string, data: string) {
  const bytes = new Uint8Array(Buffer.from(data, 'base64'))
  if (bytes.length === 0 || bytes.length > LOGO_MAX_BYTES)
    throw new Error(`A logo must be at most ${LOGO_MAX_BYTES / 1000} KB`)
  if (!SIGNATURES[contentType]!(bytes)) throw new Error(`That file is not a ${contentType}`)
  return { bytes, extension: extensionOf(contentType)! }
}

// what the audit log keeps of a logo change
const logoState = async (db: Db, id: number) => {
  const [row] = await db
    .select({
      id: entries.id,
      kind: entries.kind,
      logoKey: entries.logoKey,
      logoHidden: entries.logoHidden,
    })
    .from(entries)
    .where(eq(entries.id, id))
  return row ?? null
}

async function brand(db: Db, id: number) {
  const row = await logoState(db, id)
  if (!row) throw new Error('No such entry')
  if (row.kind !== 'brand') throw new Error('Only brands have logos')
  return row
}

export const logoActions = {
  /** Stores an uploaded logo for a brand; it replaces the one before. */
  async uploadLogo(
    db: Db,
    caller: AdminCaller,
    input: { id: number; contentType: string; data: string },
    store: Storage = storage(),
  ) {
    requireAdmin(caller)
    const { id, contentType, data } = logoUpload.parse(input)
    const { bytes, extension } = readLogo(contentType, data)

    const key = `logo-${id}-${randomUUID()}.${extension}`
    const old: { key: string | null } = { key: null }
    await brand(db, id)
    await store.put(key, { bytes, contentType })
    try {
      await audited(db, caller, {
        action: 'entry.logo',
        target: `entry ${id}`,
        read: (tx) => logoState(tx, id),
        write: async (tx) => {
          old.key = (await brand(tx, id)).logoKey
          await tx.update(entries).set({ logoKey: key }).where(eq(entries.id, id))
        },
      })
    } catch (error) {
      await store.remove(key)
      throw error
    }
    if (old.key) await store.remove(old.key)
  },

  /** Removes the uploaded logo; logo.dev, if the brand has a domain, shows instead. */
  async removeLogo(db: Db, caller: AdminCaller, input: { id: number }, store: Storage = storage()) {
    requireAdmin(caller)
    const { id } = logoRemove.parse(input)
    const old: { key: string | null } = { key: null }
    await audited(db, caller, {
      action: 'entry.logo',
      target: `entry ${id}`,
      read: (tx) => logoState(tx, id),
      write: async (tx) => {
        old.key = (await brand(tx, id)).logoKey
        await tx.update(entries).set({ logoKey: null }).where(eq(entries.id, id))
      },
    })
    if (old.key) await store.remove(old.key)
  },

  /** The "hide logo" switch: initials show instead of the logo. */
  async setLogoHidden(db: Db, caller: AdminCaller, input: { id: number; hidden: boolean }) {
    requireAdmin(caller)
    const { id, hidden } = logoHidden.parse(input)
    await audited(db, caller, {
      action: 'entry.logo-hidden',
      target: `entry ${id}`,
      read: (tx) => logoState(tx, id),
      write: async (tx) => {
        await brand(tx, id)
        await tx.update(entries).set({ logoHidden: hidden }).where(eq(entries.id, id))
      },
    })
  },
}
