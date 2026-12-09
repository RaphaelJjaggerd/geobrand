import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { auditLog, categories, entries, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'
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
  originCity: 'Porto',
  originLat: 41.15,
  originLon: -8.61,
  originCountry: 'Portugal',
  notes: 'Says "hello", then\nbreaks a line',
}
const header = 'name,kind,label,category,tier,year,city,lat,lon,country,region'
const good = 'Skyr,brand,Dairy,food,3,1990,Reykjavik,64.15,-21.94,Iceland,'
const rows = () => db.select().from(entries).orderBy(entries.id)
const log = () => db.select().from(auditLog)
const imp = (csv: string, save = true) => adminActions.importEntries(db, owner, { csv, save })

describe('importing entries from CSV', () => {
  it('saves nothing for a file with one bad row, and reports the row', async () => {
    const atSea = 'Lost,brand,Dairy,food,3,1990,Nowhere,0,-30,Iceland,'
    const report = await imp(`${header}\n${good}\n${atSea}\n`)

    expect(report.saved).toBe(false)
    expect(report.errors).toEqual([{ row: 3, message: 'The place is not on land on the map' }])
    expect(await rows()).toEqual([])
    expect(await log()).toEqual([])
  })

  it('reports a place in another country, a missing category and a bad number', async () => {
    const report = await imp(
      [
        header,
        'A,brand,Dairy,food,3,1990,Atlanta,33.75,-84.39,Mexico,',
        'B,brand,Dairy,nope,3,1990,Reykjavik,64.15,-21.94,Iceland,',
        'C,brand,Dairy,food,3,1990,Reykjavik,north,-21.94,Iceland,',
      ].join('\n'),
    )

    expect(report.errors.map((e) => e.row)).toEqual([2, 3, 4])
    expect(report.errors[0]!.message).toBe('The place is in United States on the map, not Mexico')
    expect(report.errors[1]!.message).toBe('No such category "nope"')
    expect(await rows()).toEqual([])
  })

  it('previews a good file without saving it', async () => {
    const report = await imp(`${header}\n${good}\n`, false)

    expect(report).toMatchObject({ saved: false, errors: [] })
    expect(report.rows).toEqual([
      { row: 2, action: 'create', name: 'Skyr', region: expect.any(String), originRegion: null },
    ])
    expect(await rows()).toEqual([])
  })

  it('recomputes a wrong region column and fills the initials', async () => {
    const report = await imp(
      `${header}\nCoca-Cola,brand,Soft drinks,food,1,1886,Atlanta,33.75,-84.39,United States,Texas\n`,
    )

    expect(report.saved).toBe(true)
    expect(await rows()).toMatchObject([
      { region: 'Georgia', initials: 'CC', checkedAt: '2026-03-10' },
    ])
    expect(await log()).toMatchObject([{ action: 'entry.import', target: 'entries' }])
  })

  it('round-trips: an export imported again changes nothing', async () => {
    await adminActions.saveEntry(db, owner, atlanta)
    await adminActions.saveEntry(db, owner, {
      ...atlanta,
      name: 'Pepsi, "the other"',
      originCity: undefined,
      originLat: undefined,
      originLon: undefined,
      originCountry: undefined,
      notes: undefined,
    })
    const before = await rows()

    const csv = await adminActions.exportEntries(db, owner)
    const report = await imp(csv)

    expect(report).toMatchObject({ saved: true, errors: [] })
    expect(report.rows.map((r) => r.action)).toEqual(['update', 'update'])
    // updatedAt moves on every save; every other column is as it was
    const strip = (list: typeof before) => list.map((row) => ({ ...row, updatedAt: null }))
    expect(strip(await rows())).toEqual(strip(before))
    // and the export is the same text again
    expect(await adminActions.exportEntries(db, owner)).toBe(csv)
  })

  it('refuses an id that is not an entry, and an id twice', async () => {
    await adminActions.saveEntry(db, owner, { ...atlanta, notes: undefined })
    const csv = await adminActions.exportEntries(db, owner)
    const [head, line] = csv.split('\n')
    const twice = await imp(`${head}\n${line}\n${line}\n`)
    const missing = await imp(`${head}\n${line!.replace(/^1,/, '99,')}\n`)

    expect(twice.errors).toMatchObject([{ row: 3, message: 'The id 1 is in the file twice' }])
    expect(missing.errors).toMatchObject([{ row: 2, message: 'No entry has the id 99' }])
  })

  it('refuses a file with an unknown or missing column', async () => {
    const unknown = await imp(`${header},colour\n${good},red\n`)
    const missing = await imp(`name,kind\nSkyr,brand\n`)

    expect(unknown.errors[0]!.message).toBe('Unknown column: colour')
    expect(missing.errors[0]!.message).toMatch(/^Missing column: label/)
  })

  it('leaves existing entries alone when a later row fails', async () => {
    const { id } = await adminActions.saveEntry(db, owner, { ...atlanta, notes: undefined })
    const csv = await adminActions.exportEntries(db, owner)
    const [head, line] = csv.split('\n')
    const renamed = line!.replace('Coca-Cola', 'Renamed')
    await imp(`${head}\n${renamed}\n${good.replace('Skyr', 'X')},,,,,,,,,,,,,,\n`)

    const [row] = await db.select().from(entries).where(eq(entries.id, id))
    expect(row!.name).toBe('Coca-Cola')
  })
})
