// Logo changes by the admin (PRD §3.9, D24): upload, remove, hide. Each is audited.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { auditLog, categories, entries, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { diskStorage } from '~/shared/platform/storage'

import { adminActions } from './admin.server'

const db = createDb(databaseUrl())
const store = diskStorage(mkdtempSync(path.join(tmpdir(), 'geobrand-admin-logos-')))
const owner = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const png = [0x89, 0x50, 0x4e, 0x47]

// 1: a brand with an upload, 2: a brand with none, 3: an athlete
const clean = async () => {
  await db.execute(sql`truncate audit_log, reports, entries, categories restart identity cascade`)
  await db.execute(sql`delete from "user"`)
}

beforeEach(async () => {
  await clean()
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' })
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
  const base = {
    city: 'Nairobi',
    lat: -1.29,
    lon: 36.82,
    country: 'Kenya',
    region: 'Nairobi',
    label: 'Phones',
    category: 'food',
    tier: 1 as const,
    year: 1997,
  }
  await db.insert(entries).values([
    { ...base, name: 'A', initials: 'A', kind: 'brand', logoKey: 'old.png' },
    { ...base, name: 'B', initials: 'B', kind: 'brand' },
    { ...base, name: 'C', initials: 'C', kind: 'athlete' },
  ])
  await store.put('old.png', { bytes: Uint8Array.from(png), contentType: 'image/png' })
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const upload = (id: number, bytes: number[], contentType = 'image/png') =>
  adminActions.uploadLogo(
    db,
    owner,
    { id, contentType, data: Buffer.from(bytes).toString('base64') },
    store,
  )
const row = async (id: number) => (await db.select().from(entries).where(eq(entries.id, id)))[0]!

describe('uploadLogo', () => {
  it('keeps the file, drops the old one and audits the change', async () => {
    await upload(1, [...png, 5])

    const { logoKey } = await row(1)
    expect(logoKey).not.toBe('old.png')
    expect(await store.get(logoKey!)).toMatchObject({
      bytes: Uint8Array.from([...png, 5]),
      contentType: 'image/png',
    })
    expect(await store.get('old.png')).toBeNull()
    expect(await db.select().from(auditLog)).toMatchObject([
      {
        action: 'entry.logo',
        target: 'entry 1',
        before: { logoKey: 'old.png' },
        after: { logoKey: logoKey },
      },
    ])
  })

  it('refuses a file that is not its type, an athlete, and a file that is too large', async () => {
    await expect(upload(2, [1, 2, 3])).rejects.toThrow('not a image/png')
    await expect(upload(3, png)).rejects.toThrow('Only brands')
    await expect(upload(2, new Array(500_001).fill(0))).rejects.toThrow()

    expect((await row(2)).logoKey).toBeNull()
    expect(await db.select().from(auditLog)).toEqual([])
  })
})

describe('removeLogo', () => {
  it('removes the file and the key', async () => {
    await adminActions.removeLogo(db, owner, { id: 1 }, store)

    expect((await row(1)).logoKey).toBeNull()
    expect(await store.get('old.png')).toBeNull()
    expect(await db.select().from(auditLog)).toMatchObject([{ action: 'entry.logo' }])
  })
})

describe('setLogoHidden', () => {
  it('flips the switch and audits it, before and after', async () => {
    await adminActions.setLogoHidden(db, owner, { id: 1, hidden: true })

    expect((await row(1)).logoHidden).toBe(true)
    expect(await db.select().from(auditLog)).toMatchObject([
      {
        action: 'entry.logo-hidden',
        target: 'entry 1',
        before: { logoHidden: false },
        after: { logoHidden: true },
      },
    ])
  })
})
