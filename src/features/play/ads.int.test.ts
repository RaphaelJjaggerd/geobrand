// The rewarded ad hint (PRD §3.4, §3.5; OQ12, OQ15): the token from `hint`, the reward, the cap.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { clearSettingsCache } from '~/shared/db/settings'
import { entitlements, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

import { AD_CAP, ADS_OFF, BAD_REWARD, ONE_AD } from './inputs'
import { grantAdReward, guess, hint, nextEntry, startRound } from './plays.server'
import { categories, dailyUsage, entries, guesses, plays, rounds, settings } from './schema'

const db = createDb(databaseUrl())
const map = loadGeo()

const start = new Date('2026-03-10T12:00:00Z')
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000)
const today = '2026-03-10'

const places = [
  { city: 'Turin', lat: 45.070312, lon: 7.686856, country: 'Italy', region: 'Turin' },
  { city: 'Atlanta', lat: 33.749099, lon: -84.390185, country: 'United States', region: 'Georgia' },
  { city: 'Nairobi', lat: -1.283333, lon: 36.816667, country: 'Kenya', region: 'Nairobi' },
  { city: 'Osaka', lat: 34.693725, lon: 135.502254, country: 'Japan', region: 'Osaka' },
  { city: 'Curitiba', lat: -25.427778, lon: -49.273056, country: 'Brazil', region: 'Paraná' },
]

const clean = async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

const useSettings = async (json: Record<string, unknown>) => {
  await db
    .update(settings)
    .set({ json: { round1Date: '2026-03-01', preview: false, ...json } as never })
  clearSettingsCache()
}

beforeEach(async () => {
  await clean()
  await db
    .insert(user)
    .values(['ann', 'bob'].map((id) => ({ id, name: id, email: `${id}@guest.invalid` })))
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01', preview: false } })
  await useSettings({ flags: { ads: true } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const made = await db
    .insert(entries)
    .values(
      places.map((place, i) => ({
        ...place,
        name: `Entry ${i}`,
        initials: `E${i}`,
        kind: 'brand' as const,
        label: 'Cars',
        category: 'cars',
        tier: 1 as const,
        year: 1900 + i,
        domain: `secret-${i}.example`,
      })),
    )
    .returning()
  await db
    .insert(rounds)
    .values({ date: today, number: 10, entryIds: made.map((e) => e.id), source: 'auto' })
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const as = (userId: string, now = start) => ({ userId, now, map, ipCountry: null })

async function shown(userId = 'ann') {
  const { playId } = await startRound(db, as(userId), { mode: 'daily', date: today })
  await nextEntry(db, as(userId), { playId })
  return playId
}

const askAd = async (playId: number, idx = 0, userId = 'ann', now = start) => {
  const issued = await hint(db, as(userId, now), { playId, idx, ad: true, date: today })
  if (!('token' in issued)) throw new Error('no token')
  return issued.token
}
const rows = () => db.select().from(guesses).orderBy(guesses.idx)

describe('asking for an ad hint', () => {
  it('gives a token and no hint, and leaves the entry unhinted until the reward', async () => {
    const playId = await shown()

    const issued = await hint(db, as('ann', later(5)), { playId, idx: 0, ad: true, date: today })

    expect(issued).toEqual({ idx: 0, token: expect.any(String) })
    expect(JSON.stringify(issued)).not.toContain('Italy')
    expect(await rows()).toMatchObject([{ hinted: false }])
    expect(await db.select().from(plays)).toMatchObject([{ hintsUsed: 0 }])
  })

  it('is refused with the ads flag off', async () => {
    await useSettings({ flags: { ads: false } })
    const playId = await shown()

    await expect(askAd(playId)).rejects.toThrow(ADS_OFF)
  })

  it('is never offered to a Plus player', async () => {
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
    const playId = await shown()

    await expect(askAd(playId)).rejects.toThrow(ADS_OFF)
    expect((await rows())[0]!.adToken).toBeNull()
  })

  it('is refused a second time on one entry, even after the first was abandoned', async () => {
    const playId = await shown()
    await askAd(playId)

    await expect(askAd(playId, 0, 'ann', later(10))).rejects.toThrow(ONE_AD)
  })

  it('leaves a plain hint on an entry whose ad was started refused with ONE_AD, so no second ad is offered', async () => {
    const playId = await shown()
    await askAd(playId)

    await expect(hint(db, as('ann'), { playId, idx: 0 })).rejects.toThrow(ONE_AD)
    expect((await db.select().from(plays))[0]).toMatchObject({ hintsUsed: 0 })
  })

  it('gives a player who got Plus mid-entry their hint, ad started or not', async () => {
    const playId = await shown()
    await askAd(playId)
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })

    expect(await hint(db, as('ann', later(5)), { playId, idx: 0 })).toMatchObject({
      countries: ['Italy'],
    })
  })

  it('is refused for another player, a date that is not today anywhere and a closed entry', async () => {
    const playId = await shown()

    await expect(askAd(playId, 0, 'bob')).rejects.toThrow('play')
    await expect(
      hint(db, as('ann'), { playId, idx: 0, ad: true, date: '2026-03-20' }),
    ).rejects.toThrow('not today')
    await expect(askAd(playId, 0, 'ann', later(34))).rejects.toThrow('closed')
  })

  it('is refused when the day is already at the cap', async () => {
    await useSettings({ flags: { ads: true }, adHintsPerDay: 1 })
    await db.insert(dailyUsage).values({ userId: 'ann', date: today, adHints: 1 })
    const playId = await shown()

    await expect(askAd(playId)).rejects.toThrow(AD_CAP)
  })
})

describe('the ad reward', () => {
  it('hints the entry, restarts its 30 s and counts one ad hint', async () => {
    const playId = await shown()
    const token = await askAd(playId, 0, 'ann', later(5))

    const reward = await grantAdReward(db, as('ann', later(12)), { token })

    expect(reward).toEqual({ idx: 0, countries: ['Italy'], msLeft: 30000 })
    const [row] = await rows()
    expect(row).toMatchObject({ hinted: true, shownAt: later(12) })
    expect(await db.select().from(plays)).toMatchObject([{ hintsUsed: 1 }])
    expect(await db.select().from(dailyUsage)).toMatchObject([{ userId: 'ann', adHints: 1 }])
    // the restarted clock: a pin at 40 s (28 s after the reward) still counts, capped at 500
    const pin = { lat: places[0]!.lat, lon: places[0]!.lon }
    expect(await guess(db, as('ann', later(40)), { playId, idx: 0, ...pin })).toMatchObject({
      points: 500,
    })
  })

  it('still lands after the entry ran out, within the 60 s hold', async () => {
    const playId = await shown()
    const token = await askAd(playId, 0, 'ann', later(29))

    // 54 s into the entry: past its 30 s, 25 s into the hold
    expect(await grantAdReward(db, as('ann', later(54)), { token })).toMatchObject({
      msLeft: 30000,
    })
  })

  it('still grants when the ads flag was turned off between issue and reward', async () => {
    const playId = await shown()
    const token = await askAd(playId, 0, 'ann', later(5))
    await useSettings({ flags: { ads: false } })

    const reward = await grantAdReward(db, as('ann', later(12)), { token })

    expect(reward).toMatchObject({ idx: 0 })
    expect((await rows())[0]).toMatchObject({ hinted: true })
  })

  it('is refused for a token already used', async () => {
    const playId = await shown()
    const token = await askAd(playId)
    await grantAdReward(db, as('ann', later(3)), { token })

    await expect(grantAdReward(db, as('ann', later(4)), { token })).rejects.toThrow(BAD_REWARD)
    expect(await db.select().from(dailyUsage)).toMatchObject([{ adHints: 1 }])
    expect(await db.select().from(plays)).toMatchObject([{ hintsUsed: 1 }])
  })

  it('is refused for a token past its 60 s, and the entry then times out', async () => {
    const playId = await shown()
    const token = await askAd(playId, 0, 'ann', later(5))

    await expect(grantAdReward(db, as('ann', later(66)), { token })).rejects.toThrow(BAD_REWARD)
    expect(await rows()).toMatchObject([{ hinted: false, adGrantedAt: null }])
    // opening the round again closes the abandoned entry as timed out
    await nextEntry(db, as('ann', later(66)), { playId })
    expect(await rows()).toMatchObject([{ idx: 0, timedOut: true, points: 0 }, { idx: 1 }])
  })

  it('holds the entry open while the ad plays, past its own 30 s', async () => {
    const playId = await shown()
    await askAd(playId, 0, 'ann', later(20))

    // 40 s into the entry, 20 s into the hold: still the same open entry
    expect(await nextEntry(db, as('ann', later(40)), { playId })).toMatchObject({ idx: 0 })
    expect(await rows()).toMatchObject([{ guessedAt: null }])
  })

  it('is refused for another player’s token and for one that was never issued', async () => {
    const playId = await shown()
    const token = await askAd(playId)

    await expect(grantAdReward(db, as('bob', later(3)), { token })).rejects.toThrow(BAD_REWARD)
    await expect(grantAdReward(db, as('ann', later(3)), { token: 'made-up' })).rejects.toThrow(
      BAD_REWARD,
    )
    expect(await rows()).toMatchObject([{ hinted: false }])
  })

  it('is refused once the entry was guessed', async () => {
    const playId = await shown()
    const token = await askAd(playId)
    await guess(db, as('ann', later(4)), { playId, idx: 0 })

    await expect(grantAdReward(db, as('ann', later(5)), { token })).rejects.toThrow(BAD_REWARD)
  })

  it('is refused to a player who became Plus after asking', async () => {
    const playId = await shown()
    const token = await askAd(playId)
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })

    await expect(grantAdReward(db, as('ann', later(3)), { token })).rejects.toThrow(BAD_REWARD)
  })

  it('holds the daily cap across entries: a refused first token, one reward, then no more asks', async () => {
    await useSettings({ flags: { ads: true }, adHintsPerDay: 1 })
    const playId = await shown()
    const first = await askAd(playId, 0)
    await guess(db, as('ann', later(1)), { playId, idx: 0 })
    await nextEntry(db, as('ann', later(2)), { playId })
    const second = await askAd(playId, 1, 'ann', later(3))
    // the first entry was guessed above, so its token is refused
    await expect(grantAdReward(db, as('ann', later(4)), { token: first })).rejects.toThrow(
      BAD_REWARD,
    )
    expect(await grantAdReward(db, as('ann', later(4)), { token: second })).toMatchObject({
      idx: 1,
    })

    // the day is at its cap of one: a third ask on a later entry is refused at once
    await guess(db, as('ann', later(5)), { playId, idx: 1 })
    await nextEntry(db, as('ann', later(6)), { playId })
    await expect(askAd(playId, 2, 'ann', later(7))).rejects.toThrow(AD_CAP)
  })

  it('refuses the second of two tokens rewarded at the cap', async () => {
    await useSettings({ flags: { ads: true }, adHintsPerDay: 1 })
    const one = await shown('ann')
    // two plays of the same user on one day: archive of the same round is not allowed before it is
    // over, so the second token comes from the same play's second entry after the first was asked
    const first = await askAd(one, 0)
    await db.update(guesses).set({ guessedAt: null })
    await db.insert(guesses).values({
      playId: one,
      userId: 'ann',
      entryId: (await rows())[0]!.entryId,
      idx: 1,
      shownAt: start,
      adToken: 'second',
      adIssuedAt: start,
      adDate: today,
    })

    await grantAdReward(db, as('ann', later(2)), { token: first })
    await expect(grantAdReward(db, as('ann', later(2)), { token: 'second' })).rejects.toThrow(
      AD_CAP,
    )
    expect(await db.select().from(dailyUsage)).toMatchObject([{ adHints: 1 }])
  })
})
