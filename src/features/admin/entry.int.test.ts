import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { auditLog, categories, entries, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'
import { serverGeo } from './geo.server'
import type { EntrySave } from './inputs'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, entries, categories restart identity cascade`)
  await db.delete(user)
  await db.insert(user).values({ id: 'owner', name: 'O', email: 'o@example.com', role: 'admin' })
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
})

const atlanta: EntrySave = {
  name: 'Coca-Cola',
  kind: 'brand',
  label: 'Soft drinks',
  category: 'food',
  tier: 1,
  year: 1886,
  city: 'Atlanta',
  lat: 33.75,
  lon: -84.39,
  country: 'United States',
}
const porto = { originCity: 'Porto', originLat: 41.15, originLon: -8.61, originCountry: 'Portugal' }

const rows = () => db.select().from(entries)
const log = () => db.select().from(auditLog).orderBy(auditLog.id)

describe('saving an entry', () => {
  it('takes the region from hit at its coordinates, and the founding region too', async () => {
    const { id, region, originRegion } = await adminActions.saveEntry(db, owner, {
      ...atlanta,
      ...porto,
      // a region sent by the client is not read
      region: 'Texas',
    } as EntrySave)

    const geo = serverGeo()
    expect(region).toBe(geo.hit(33.75, -84.39)!.r)
    expect(originRegion).toBe(geo.hit(41.15, -8.61)!.r)
    expect(region).toBe('Georgia')
    const [saved] = await db.select().from(entries).where(eq(entries.id, id))
    expect(saved).toMatchObject({
      status: 'live',
      region: 'Georgia',
      originRegion: 'Porto',
      originCountry: 'Portugal',
      checkedAt: '2026-03-10',
    })
  })

  it('refuses a point at sea or in another country, and saves nothing', async () => {
    const atSea = { ...atlanta, lat: 0, lon: -30 }
    await expect(adminActions.saveEntry(db, owner, atSea)).rejects.toThrow('not on land')
    // Atlanta is not in Mexico
    const wrong = { ...atlanta, country: 'Mexico' }
    await expect(adminActions.saveEntry(db, owner, wrong)).rejects.toThrow(
      'is in United States on the map, not Mexico',
    )
    // the founding place is held to the same rule
    const badOrigin = { ...atlanta, ...porto, originLat: 0, originLon: -30 }
    await expect(adminActions.saveEntry(db, owner, badOrigin)).rejects.toThrow(
      'The founding place is not on land',
    )
    expect(await rows()).toEqual([])
    expect(await log()).toEqual([])
  })

  it('refuses a founding place that is only partly given, and an unknown category', async () => {
    await expect(
      adminActions.saveEntry(db, owner, { ...atlanta, originCity: 'Porto' }),
    ).rejects.toThrow('The founding place needs')
    await expect(
      adminActions.saveEntry(db, owner, { ...atlanta, category: 'nope' }),
    ).rejects.toThrow('No such category')
    expect(await rows()).toEqual([])
  })

  it('makes initials from the name, and keeps the ones given', async () => {
    await adminActions.saveEntry(db, owner, atlanta)
    await adminActions.saveEntry(db, owner, { ...atlanta, name: 'Pepsi', initials: 'PX' })
    expect((await rows()).map((e) => e.initials).sort()).toEqual(['CC', 'PX'])
  })

  it('edits in place: the status stays, the region follows a moved pin, a cleared origin is removed', async () => {
    const { id } = await adminActions.saveEntry(db, owner, { ...atlanta, ...porto })
    await adminActions.setEntryStatus(db, owner, { id, status: 'review' })

    // moved to Nairobi, with no founding place
    await adminActions.saveEntry(db, owner, {
      ...atlanta,
      id,
      city: 'Nairobi',
      country: 'Kenya',
      lat: -1.29,
      lon: 36.82,
    })
    const [saved] = await rows()
    expect(saved).toMatchObject({
      id,
      status: 'review',
      country: 'Kenya',
      region: serverGeo().hit(-1.29, 36.82)!.r,
      originCity: null,
      originLat: null,
      originCountry: null,
      originRegion: null,
    })
    await expect(adminActions.saveEntry(db, owner, { ...atlanta, id: 999 })).rejects.toThrow(
      'No such entry',
    )
  })

  it('writes the state before and after', async () => {
    const { id } = await adminActions.saveEntry(db, owner, atlanta)
    await adminActions.saveEntry(db, owner, { ...atlanta, id, tier: 2 })

    const [created, updated] = await log()
    expect(created).toMatchObject({
      action: 'entry.create',
      target: `entry ${id}`,
      before: null,
      after: { tier: 1 },
    })
    expect(updated).toMatchObject({
      action: 'entry.update',
      target: `entry ${id}`,
      before: { tier: 1 },
      after: { tier: 2 },
    })
  })
})

describe('hiding an entry', () => {
  it('writes the status before and after, and refuses an unknown entry', async () => {
    const { id } = await adminActions.saveEntry(db, owner, atlanta)
    await adminActions.setEntryStatus(db, owner, { id, status: 'hidden' })
    expect((await log()).at(-1)).toMatchObject({
      action: 'entry.status',
      before: { status: 'live' },
      after: { status: 'hidden' },
    })
    await expect(
      adminActions.setEntryStatus(db, owner, { id: 999, status: 'live' }),
    ).rejects.toThrow('No such entry')
  })
})
