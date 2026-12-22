// Preview mode (PRD §3.15): while the `preview` setting is on, playing needs an account and
// Plus checkout and ads are off.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import {
  PREVIEW_LOCKED,
  PREVIEW_NEEDS_ACCOUNT,
  PREVIEW_NO_ADS,
  PREVIEW_NO_SALES,
  PREVIEW_ONE_GAME,
} from '~/core/preview'
import { adsRunning, DEFAULT_SETTINGS } from '~/core/settings'
import { startCheckout } from '~/features/billing/checkout.server'
import { startPaystackCheckout } from '~/features/billing/paystack-checkout.server'
import { plusPage } from '~/features/billing/plus.server'
import { guess, hint, nextEntry, startRound, todayStatus } from '~/features/play/plays.server'
import { createRoom, joinRoom } from '~/features/rooms/rooms.server'
import { categories, entries, rounds } from '~/features/play/schema'
import { createDb } from '~/shared/db/client'
import { rooms, settings, user } from '~/shared/db/schema'
import { clearSettingsCache, readSettings } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'
import { stubPaystack } from '~/shared/platform/paystack'
import { stubStripe } from '~/shared/platform/stripe'

const db = createDb(databaseUrl())

const now = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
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

// Admin cannot turn the preview on or off (only going live ends it, golive.int.test.ts), so the
// row is written directly
const save = async (preview: boolean) => {
  await db.update(settings).set({
    json: {
      round1Date: '2026-03-01',
      flags: { ...DEFAULT_SETTINGS.flags, ads: true, rooms: true, paystack: true },
      preview,
    },
  })
  clearSettingsCache()
}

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

const create = (userId: string) =>
  createRoom(db, { userId, now }, { mode: 'brands', size: 4, roundSpec: { kind: 'normal' } }, link)

const addBea = () => db.insert(user).values({ id: 'bea', name: 'Bea', email: 'bea@example.com' })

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

  it('refuses a waitlisted player a new room and a seat in one', async () => {
    await room()
    await addBea()

    await expect(create('ann')).rejects.toThrow(PREVIEW_LOCKED)
    await expect(join('bea')).rejects.toThrow(PREVIEW_LOCKED)
    // the one room is the one made by hand, with nobody new in it
    expect((await db.select().from(rooms)).map((r) => r.players)).toEqual([['ann']])
  })

  it('lets an admin make a room and take a seat', async () => {
    await room()

    expect(await create('owner')).toMatchObject({ token: expect.any(String) })
    expect(await join('owner')).toMatchObject({ code: 'WORD-10' })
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

const tomorrow = '2026-03-11'
const nextDay = new Date('2026-03-11T12:00:00Z')

async function addTomorrow() {
  const [first] = await db.select().from(rounds)
  await db
    .insert(rounds)
    .values({ date: tomorrow, number: 11, entryIds: first!.entryIds, source: 'auto' })
}

const startNextDay = (userId: string) =>
  startRound(db, { userId, now: nextDay, ipCountry: null }, { mode: 'daily', date: tomorrow })

async function finish(userId: string, playId: number) {
  const map = loadGeo()
  for (let idx = 0; idx < 5; idx++) {
    await nextEntry(db, { userId, now }, { playId })
    await guess(db, { userId, now, map }, { playId, idx })
  }
}

const status = (userId: string, date = today, at = now) =>
  todayStatus(db, { userId, now: at }, { date })

describe("a waitlisted player's one game", () => {
  beforeEach(addTomorrow)

  it('is resumed until it is finished, then a second daily play is refused', async () => {
    const { playId } = await start('ann')
    expect(await start('ann')).toEqual({ playId, idx: 0 })
    expect(await status('ann')).toMatchObject({ used: false })

    await finish('ann', playId)

    await expect(start('ann')).rejects.toThrow(PREVIEW_ONE_GAME)
    await expect(startNextDay('ann')).rejects.toThrow(PREVIEW_ONE_GAME)
    expect(await status('ann')).toMatchObject({ used: true })
    expect(await status('ann', tomorrow, nextDay)).toMatchObject({ used: true })
  })

  it('is used up by a game left unfinished on an earlier day', async () => {
    await start('ann')

    await expect(startNextDay('ann')).rejects.toThrow(PREVIEW_ONE_GAME)
    expect(await status('ann', tomorrow, nextDay)).toMatchObject({ used: true })
  })

  it('stays one when two days are asked for at once', async () => {
    const made = await Promise.allSettled([start('ann'), startNextDay('ann')])

    expect(made.filter((one) => one.status === 'fulfilled')).toHaveLength(1)
  })

  it('leaves Practice, Places and the Archive locked', async () => {
    const who = { userId: 'ann', now: nextDay, ipCountry: null }
    for (const input of [
      { mode: 'practice', today: tomorrow },
      { mode: 'places', today: tomorrow },
      { mode: 'archive', date: today, today: tomorrow },
    ])
      await expect(startRound(db, who, input)).rejects.toThrow(PREVIEW_LOCKED)
  })

  it('does not hold an admin', async () => {
    const { playId } = await start('owner')
    await finish('owner', playId)

    expect(await startNextDay('owner')).toMatchObject({ idx: 0 })
    expect(await status('owner')).toMatchObject({ used: false })
    expect(
      await startRound(db, { userId: 'owner', now, ipCountry: null }, { mode: 'places', today }),
    ).toMatchObject({ idx: 0 })
  })

  it('ends at go-live', async () => {
    const { playId } = await start('ann')
    await finish('ann', playId)
    await save(false)

    expect(await startNextDay('ann')).toMatchObject({ idx: 0 })
    expect(await status('ann')).toMatchObject({ used: false })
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

  it('lets a player make a room and take a seat in one', async () => {
    await room()
    await addBea()

    expect(await create('ann')).toMatchObject({ token: expect.any(String) })
    expect(await join('bea')).toMatchObject({ code: 'WORD-10' })
  })

  it('sells Plus and runs ads', async () => {
    expect((await checkout()).url).toEqual(expect.any(String))
    expect(await plusPage(db, { userId: 'ann', now })).toMatchObject({ onSale: true })
    expect(adsRunning(await readSettings(db))).toBe(true)
    expect(await askForAd()).toMatchObject({ token: expect.any(String) })
  })
})
