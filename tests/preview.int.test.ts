// Preview mode (PRD §3.15): while the `preview` setting is on, playing needs an account and
// Plus checkout and ads are off.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { PREVIEW_NEEDS_ACCOUNT, PREVIEW_NO_ADS, PREVIEW_NO_SALES } from '~/core/preview'
import { adsRunning, DEFAULT_SETTINGS } from '~/core/settings'
import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { startCheckout } from '~/features/billing/checkout.server'
import { startPaystackCheckout } from '~/features/billing/paystack-checkout.server'
import { plusPage } from '~/features/billing/plus.server'
import { hint, nextEntry, startRound } from '~/features/play/plays.server'
import { joinRoom } from '~/features/rooms/rooms.server'
import { categories, entries, rounds } from '~/features/play/schema'
import { createDb } from '~/shared/db/client'
import { auditLog, rooms, settings, user } from '~/shared/db/schema'
import { clearSettingsCache, readSettings } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import { stubPaystack } from '~/shared/platform/paystack'
import { stubStripe } from '~/shared/platform/stripe'

const db = createDb(databaseUrl())

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const origin = 'https://geobrand.test'
const link = { secret: 'preview_test_only', wsUrl: 'ws://rooms.test' }

const clean = async () => {
  await db.execute(
    sql`truncate audit_log, rooms, guesses, plays, rounds, entries, categories, settings, entitlements restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
}

beforeEach(async () => {
  await clean()
  await db.insert(user).values([
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
    { id: 'ann', name: 'Ann', email: 'ann@example.com' },
    { id: 'guest', name: 'Guest', email: 'guest@guest.invalid', isAnonymous: true },
  ])
  // no `preview` in the row: it is on until the owner turns it off
  await db.insert(settings).values({
    id: 1,
    json: { round1Date: '2026-03-01', flags: { ads: true, rooms: true, paystack: true } },
  })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const made = await db
    .insert(entries)
    .values(
      [1, 2, 3, 4, 5].map((i) => ({
        name: `Entry ${i}`,
        initials: `E${i}`,
        kind: 'brand' as const,
        label: 'Cars',
        category: 'cars',
        tier: 1 as const,
        year: 1900 + i,
        city: 'Nairobi',
        lat: -1.28,
        lon: 36.82,
        country: 'Kenya',
        region: 'Nairobi',
      })),
    )
    .returning()
  await db
    .insert(rounds)
    .values({ date: today, number: 10, entryIds: made.map((e) => e.id), source: 'auto' })
  clearSettingsCache()
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const save = (preview: boolean) =>
  adminActions.saveSettings(db, owner, {
    ...DEFAULT_SETTINGS,
    round1Date: '2026-03-01',
    flags: { ...DEFAULT_SETTINGS.flags, ads: true, rooms: true, paystack: true },
    preview,
  })

const start = (userId: string) =>
  startRound(db, { userId, now, ipCountry: null }, { mode: 'daily', date: today })

const checkout = () =>
  startCheckout(db, stubStripe().stripe, { userId: 'ann', now, plan: 'monthly', origin })

const paystackCheckout = () =>
  startPaystackCheckout(db, stubPaystack().paystack, {
    userId: 'ann',
    now,
    plan: 'lifetime',
    currency: 'USD',
    origin,
  })

async function room() {
  const [made] = await db
    .insert(rooms)
    .values({
      code: 'WORD-10',
      hostId: 'ann',
      mode: 'brands',
      size: 4,
      roundSpec: { kind: 'normal' },
      players: ['ann'],
    })
    .returning()
  return made!
}

const join = (userId: string) =>
  joinRoom(db, { userId, now }, { code: 'WORD-10', nickname: userId }, link)

/** Asks for an ad token for the first entry of a signed-in player's round. */
async function askForAd() {
  const { playId } = await start('ann')
  await nextEntry(db, { userId: 'ann', now }, { playId })
  return hint(db, { userId: 'ann', now }, { playId, idx: 0, ad: true, date: today })
}

describe('while preview is on', () => {
  it('refuses a guest a round and lets a signed-in player start one', async () => {
    await expect(start('guest')).rejects.toThrow(PREVIEW_NEEDS_ACCOUNT)
    expect(await start('ann')).toMatchObject({ idx: 0 })
  })

  it('refuses a guest a seat in a room', async () => {
    await room()

    await expect(join('guest')).rejects.toThrow(PREVIEW_NEEDS_ACCOUNT)
    expect((await db.select().from(rooms))[0]!.players).toEqual(['ann'])
  })

  it('refuses a Stripe and a Paystack checkout, and the Plus page says nothing is on sale', async () => {
    await expect(checkout()).rejects.toThrow(PREVIEW_NO_SALES)
    await expect(paystackCheckout()).rejects.toThrow(PREVIEW_NO_SALES)
    expect(await plusPage(db, { userId: 'ann', now })).toMatchObject({ onSale: false })
  })

  it('offers no ad and issues no ad token', async () => {
    expect(adsRunning(await readSettings(db))).toBe(false)
    await expect(askForAd()).rejects.toThrow(PREVIEW_NO_ADS)
  })
})

describe('once preview is off', () => {
  beforeEach(() => save(false))

  it('lets a guest start a round and take a seat in a room', async () => {
    await room()

    expect(await start('guest')).toMatchObject({ idx: 0 })
    await join('guest')
    expect((await db.select().from(rooms))[0]!.players).toEqual(['ann', 'guest'])
  })

  it('sells Plus and runs ads', async () => {
    expect((await checkout()).url).toEqual(expect.any(String))
    expect(await plusPage(db, { userId: 'ann', now })).toMatchObject({ onSale: true })
    expect(adsRunning(await readSettings(db))).toBe(true)
    expect(await askForAd()).toMatchObject({ token: expect.any(String) })
  })

  it('was audited, from on to off', async () => {
    const [row] = await db.select().from(auditLog)

    expect(row).toMatchObject({
      action: 'settings.save',
      adminId: 'owner',
      after: { preview: false },
    })
    expect(row!.before).not.toHaveProperty('preview', false)
  })
})
