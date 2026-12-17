import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { createDb } from '~/shared/db/client'
import { auditLog, rounds, settings, user } from '~/shared/db/schema'
import { readSettings } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, settings, rounds restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' })
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
})

const stored = async () => (await db.select().from(settings))[0]!.json
const save = (change: object) =>
  adminActions.saveSettings(db, owner, {
    ...DEFAULT_SETTINGS,
    round1Date: '2026-03-01',
    ...change,
  })

describe('the settings', () => {
  it('reads the defaults for keys the row does not hold', async () => {
    expect(await readSettings(db)).toEqual({ ...DEFAULT_SETTINGS, round1Date: '2026-03-01' })
    expect(DEFAULT_SETTINGS).toMatchObject({
      timerSeconds: 30,
      practicePerDay: 3,
      reportsPerDay: 10,
      preview: true,
      roomSizeFree: 4,
      roomSizePlus: 12,
      flags: { logos: true, facebook: false },
    })
  })

  it('gives a changed practice limit to the next read, without a restart', async () => {
    expect((await readSettings(db)).practicePerDay).toBe(3)

    await save({ practicePerDay: 7 })

    expect((await readSettings(db)).practicePerDay).toBe(7)
  })

  it('answers from its cache until a save clears it', async () => {
    await readSettings(db)
    // written behind the back of the one writer
    await db.update(settings).set({ json: { round1Date: '2026-03-01', practicePerDay: 9 } })

    expect((await readSettings(db)).practicePerDay).toBe(3)
  })

  it('gives a saved round 1 date to the next read, numbers that day 1 and audits it', async () => {
    await db.insert(rounds).values([
      { date: '2026-03-09', number: 9, entryIds: [1, 2, 3, 4, 5], source: 'auto' },
      { date: '2026-03-10', number: 10, entryIds: [1, 2, 3, 4, 5], source: 'auto' },
      { date: '2026-03-11', number: 11, entryIds: [1, 2, 3, 4, 5], source: 'auto' },
    ])

    await save({ round1Date: '2026-03-10' })

    expect((await readSettings(db)).round1Date).toBe('2026-03-10')
    const numbers = await db.select({ date: rounds.date, number: rounds.number }).from(rounds)
    expect(Object.fromEntries(numbers.map((r) => [r.date, r.number]))).toEqual({
      '2026-03-09': 0,
      '2026-03-10': 1,
      '2026-03-11': 2,
    })
    const [row] = await db.select().from(auditLog)
    expect(row).toMatchObject({
      action: 'settings.save',
      before: { round1Date: '2026-03-01' },
      after: { round1Date: '2026-03-10' },
    })
  })

  it('writes the change to the audit log, before and after', async () => {
    await save({ practicePerDay: 7 })

    const [row] = await db.select().from(auditLog)
    expect(row).toMatchObject({
      adminId: 'owner',
      action: 'settings.save',
      target: 'settings',
      before: { round1Date: '2026-03-01' },
      after: { round1Date: '2026-03-01', practicePerDay: 7 },
    })
  })

  it.each([
    ['a round 1 date that is not a day', { round1Date: '2026-3-1' }],
    ['a timer of zero', { timerSeconds: 0 }],
    ['half a practice round', { practicePerDay: 1.5 }],
    ['a negative ad hint cap', { adHintsPerDay: -1 }],
    ['an exchange rate of zero', { exchangeRates: { KES: 0 } }],
    ['a free room bigger than a Plus room', { roomSizeFree: 13 }],
  ])('refuses %s and changes nothing', async (_, change) => {
    await expect(save(change)).rejects.toThrow()

    expect(await stored()).toEqual({ round1Date: '2026-03-01' })
  })
})
