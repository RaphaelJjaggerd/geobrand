// A price changed on the Settings screen against the Plus page's read (PRD §3.7).
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { createDb } from '~/shared/db/client'
import { auditLog, entitlements, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { plusPage } from '~/features/billing/plus.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const now = new Date('2026-03-10T12:00:00Z')
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const ann = { userId: 'ann', now }

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, settings, entitlements restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
    { id: 'ann', name: 'Ann', email: 'ann@guest.invalid' },
  ])
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
})

describe('the Plus page read', () => {
  it("offers the spec's three prices before anyone has set any", async () => {
    expect(await plusPage(db, ann)).toEqual({
      plus: false,
      manage: false,
      practicePerDay: 3,
      archiveDays: 7,
      plans: [
        { id: 'monthly', cents: 299 },
        { id: 'yearly', cents: 2400 },
        { id: 'lifetime', cents: 5000 },
      ],
    })
  })

  it('returns a price changed in Settings on the next read, and the change is audited', async () => {
    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, monthly: { USD: 399 } },
    })

    expect((await plusPage(db, ann)).plans[0]).toEqual({ id: 'monthly', cents: 399 })
    const [row] = await db.select().from(auditLog)
    expect(row).toMatchObject({
      action: 'settings.save',
      after: { prices: { monthly: { USD: 399 } } },
    })
  })

  it('leaves out a plan whose price is not set', async () => {
    await adminActions.saveSettings(db, owner, {
      ...DEFAULT_SETTINGS,
      prices: { ...DEFAULT_SETTINGS.prices, lifetime: {} },
    })

    expect((await plusPage(db, ann)).plans.map((p) => p.id)).toEqual(['monthly', 'yearly'])
  })

  it('says Plus is on for a player with an entitlement', async () => {
    await db.insert(entitlements).values({
      userId: 'ann',
      kind: 'lifetime',
      provider: 'admin',
      activeUntil: null,
    })

    expect((await plusPage(db, ann)).plus).toBe(true)
  })

  it.each([
    ['a price of zero', { USD: 0 }],
    ['half a cent', { USD: 2.5 }],
  ])('refuses %s in Settings', async (_, monthly) => {
    await expect(
      adminActions.saveSettings(db, owner, {
        ...DEFAULT_SETTINGS,
        prices: { ...DEFAULT_SETTINGS.prices, monthly },
      }),
    ).rejects.toThrow()
  })
})
