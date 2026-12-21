import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { entitlements, entryStats, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'

import { NEEDS_PLUS, NOT_OVER_YET, OUT_OF_HINTS } from './inputs'
import { guess, hint, nextEntry, playResult, startRound, todayStatus } from './plays.server'
import { categories, entries, guesses, plays, rounds, settings } from './schema'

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

let ids: number[]

beforeEach(async () => {
  await clean()
  await db
    .insert(user)
    .values(['ann', 'bob'].map((id) => ({ id, name: id, email: `${id}@guest.invalid` })))
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01', preview: false } })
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
  ids = made.map((e) => e.id)
  await db.insert(rounds).values({ date: today, number: 10, entryIds: ids, source: 'auto' })
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

const as = (userId: string, now = start) => ({ userId, now, map, ipCountry: null })
const daily = { mode: 'daily', date: today }

async function shown(userId = 'ann') {
  const { playId } = await startRound(db, as(userId), daily)
  await nextEntry(db, as(userId), { playId })
  return playId
}

const pinOn = (i: number) => ({ lat: places[i]!.lat, lon: places[i]!.lon })
const rows = () => db.select().from(guesses).orderBy(guesses.idx)

/** What must not be in a response while these entries are unguessed. */
function expectNoLeak(response: unknown, from = 0) {
  const text = JSON.stringify(response)
  places.slice(from).forEach((p, i) => {
    for (const secret of [p.lat, p.lon, p.country, p.region, p.city, `secret-${i + from}`]) {
      expect(text).not.toContain(String(secret))
    }
  })
}

describe('the crowd numbers on the reveal', () => {
  it('are nothing for an entry with no stats yet', async () => {
    const playId = await shown()

    expect(await guess(db, as('ann'), { playId, idx: 0 })).toMatchObject({ crowd: null })
  })

  it('are the stored shares of the entry guessed', async () => {
    const stats = (i: number, countryPct: number, regionPct: number) => ({
      entryId: ids[i]!,
      plays: 8,
      countryPct,
      regionPct,
      avgKm: 100,
      updatedAt: start,
    })
    // other entries on both sides, so neither the first row nor the last is the right one
    await db.insert(entryStats).values([stats(1, 12, 6), stats(0, 62, 31), stats(2, 90, 45)])
    const playId = await shown()

    const { crowd } = await guess(db, as('ann'), { playId, idx: 0 })

    expect(crowd).toEqual({ countryPct: 62, regionPct: 31 })
  })
})

describe('startRound', () => {
  it('creates a daily play and returns no entry', async () => {
    const response = await startRound(db, as('ann'), { ...daily, tz: 'Africa/Nairobi' })

    expect(response).toEqual({ playId: expect.any(Number), idx: 0 })
    expectNoLeak(response)
    expect(await db.select().from(plays)).toMatchObject([
      { userId: 'ann', mode: 'daily', clientDate: today, tz: 'Africa/Nairobi', startedAt: start },
    ])
  })

  it('stores the ipCountry it is given', async () => {
    await startRound(db, { ...as('ann'), ipCountry: 'KE' }, daily)

    expect(await db.select().from(plays)).toMatchObject([{ ipCountry: 'KE' }])
  })

  it('stores the device it is given', async () => {
    await startRound(db, { ...as('ann'), device: 'phone' }, daily)

    expect(await db.select().from(plays)).toMatchObject([{ device: 'phone' }])
  })

  it('returns the same play and the next index on a second call', async () => {
    const playId = await shown()
    await guess(db, as('ann'), { playId, idx: 0 })

    expect(await startRound(db, as('ann'), daily)).toEqual({ playId, idx: 1 })
    expect(await db.select().from(plays)).toHaveLength(1)
  })

  it('refuses a date that is nowhere today', async () => {
    await db
      .insert(rounds)
      .values({ date: '2026-03-13', number: 13, entryIds: ids, source: 'auto' })

    await expect(startRound(db, as('ann'), { mode: 'daily', date: '2026-03-13' })).rejects.toThrow(
      'date',
    )
  })

  it('refuses a daily play when the user has another play of the round', async () => {
    const [round] = await db.select().from(rounds)
    await db.insert(plays).values({
      userId: 'ann',
      roundId: round!.id,
      mode: 'archive',
      startedAt: start,
      clientDate: today,
    })

    await expect(startRound(db, as('ann'), daily)).rejects.toThrow('already')
  })
})

describe('startRound from the archive', () => {
  const past = (date: string) => ({ mode: 'archive', date, today })
  const roundOn = (date: string, number: number) =>
    db.insert(rounds).values({ date, number, entryIds: ids, source: 'auto' })
  const finish = async (playId: number) => {
    for (let idx = 0; idx < 5; idx++) {
      await nextEntry(db, as('ann'), { playId })
      await guess(db, as('ann'), { playId, idx })
    }
  }

  it('creates an archive play of a past round, which plays that round’s entries', async () => {
    await roundOn('2026-03-07', 7)

    const { playId, idx } = await startRound(db, as('ann'), past('2026-03-07'))

    expect(idx).toBe(0)
    expect(await db.select().from(plays)).toMatchObject([
      { id: playId, mode: 'archive', clientDate: today },
    ])
    expect(await nextEntry(db, as('ann'), { playId })).toMatchObject({ entryId: ids[0] })
  })

  it('resumes an unfinished archive play', async () => {
    await roundOn('2026-03-07', 7)
    const { playId } = await startRound(db, as('ann'), past('2026-03-07'))
    await nextEntry(db, as('ann'), { playId })
    await guess(db, as('ann'), { playId, idx: 0 })

    expect(await startRound(db, as('ann'), past('2026-03-07'))).toEqual({ playId, idx: 1 })
  })

  it('starts a new play to replay a finished one', async () => {
    await roundOn('2026-03-07', 7)
    const first = await startRound(db, as('ann'), past('2026-03-07'))
    await finish(first.playId)

    const again = await startRound(db, as('ann'), past('2026-03-07'))

    expect(again.idx).toBe(0)
    expect(again.playId).not.toBe(first.playId)
  })

  it('replays a round already played as the daily one', async () => {
    await roundOn('2026-03-07', 7)
    const [round] = await db.select().from(rounds).where(eq(rounds.date, '2026-03-07'))
    await db.insert(plays).values({
      userId: 'ann',
      roundId: round!.id,
      mode: 'daily',
      startedAt: start,
      finishedAt: start,
      clientDate: '2026-03-07',
    })

    const { playId } = await startRound(db, as('ann'), past('2026-03-07'))

    expect(await db.select().from(plays).orderBy(plays.id)).toMatchObject([
      { mode: 'daily' },
      { id: playId, mode: 'archive' },
    ])
  })

  it('refuses today’s round, and yesterday’s until it has ended everywhere', async () => {
    await roundOn('2026-03-09', 9)
    const early = new Date('2026-03-10T11:00:00Z')

    await expect(startRound(db, as('ann'), past(today))).rejects.toThrow(NOT_OVER_YET)
    await expect(startRound(db, as('ann', early), past('2026-03-09'))).rejects.toThrow(NOT_OVER_YET)
    expect(await db.select().from(plays)).toHaveLength(0)
  })

  it('refuses day 8 without Plus, and not day 7', async () => {
    await roundOn('2026-03-03', 3)
    await roundOn('2026-03-02', 2)

    await expect(startRound(db, as('ann'), past('2026-03-02'))).rejects.toThrow(NEEDS_PLUS)
    expect(await db.select().from(plays)).toHaveLength(0)
    await expect(startRound(db, as('ann'), past('2026-03-03'))).resolves.toMatchObject({ idx: 0 })
  })

  it('opens day 8 with an admin entitlement', async () => {
    await roundOn('2026-03-02', 2)
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })

    await expect(startRound(db, as('ann'), past('2026-03-02'))).resolves.toMatchObject({ idx: 0 })
  })

  it('refuses a today that is nowhere today, which would unlock an old round', async () => {
    await roundOn('2026-03-02', 2)

    await expect(
      startRound(db, as('ann'), { mode: 'archive', date: '2026-03-02', today: '2026-03-03' }),
    ).rejects.toThrow('date')
  })
})

describe('nextEntry', () => {
  it('shows the first entry with the time left, and nothing about where it is', async () => {
    const { playId } = await startRound(db, as('ann'), daily)

    const response = await nextEntry(db, as('ann'), { playId })

    expect(response).toEqual({
      idx: 0,
      entryId: ids[0],
      name: 'Entry 0',
      initials: 'E0',
      kind: 'brand',
      label: 'Cars',
      year: 1900,
      tier: 1,
      logo: null,
      msLeft: 30000,
      msTotal: 30000,
    })
    expectNoLeak(response)
  })

  it('does not restart the clock of an entry already shown', async () => {
    const playId = await shown()

    const again = await nextEntry(db, as('ann', later(10)), { playId })

    expect(again).toMatchObject({ idx: 0, msLeft: 20000 })
    expect(await rows()).toMatchObject([{ shownAt: start }])
  })

  it('closes an entry whose time has passed and shows the next', async () => {
    const playId = await shown()

    const response = await nextEntry(db, as('ann', later(34)), { playId })

    expect(response).toMatchObject({ idx: 1, name: 'Entry 1', msLeft: 30000 })
    expectNoLeak(response, 1)
    expect(await rows()).toMatchObject([
      { idx: 0, timedOut: true, points: 0, guessedAt: later(34) },
      { idx: 1, guessedAt: null },
    ])
  })

  it('takes the timer from settings', async () => {
    await db
      .update(settings)
      .set({ json: { round1Date: '2026-03-01', preview: false, timerSeconds: 45 } })
    const playId = await shown()

    expect(await nextEntry(db, as('ann', later(40)), { playId })).toMatchObject({
      idx: 0,
      msLeft: 5000,
    })
    expect(await guess(db, as('ann', later(40)), { playId, idx: 0, ...pinOn(0) })).toMatchObject({
      points: 1000,
    })
  })

  it('finishes the play after the fifth guess', async () => {
    const playId = await shown()
    for (let idx = 0; idx < 5; idx++) {
      await nextEntry(db, as('ann'), { playId })
      await guess(db, as('ann', later(idx)), { playId, idx, ...pinOn(idx) })
    }

    expect(await nextEntry(db, as('ann'), { playId })).toBeNull()
    expect(await db.select().from(plays)).toMatchObject([{ total: 5000, finishedAt: later(4) }])
  })

  it("refuses another user's play", async () => {
    const playId = await shown()

    await expect(nextEntry(db, as('bob'), { playId })).rejects.toThrow('play')
  })

  it('shows the next entry to two calls at once on a timed-out entry', async () => {
    const playId = await shown()

    const both = await Promise.all([
      nextEntry(db, as('ann', later(34)), { playId }),
      nextEntry(db, as('ann', later(34)), { playId }),
    ])

    expect(both).toMatchObject([{ idx: 1 }, { idx: 1 }])
    expect(await rows()).toMatchObject([{ idx: 0, timedOut: true }, { idx: 1 }])
  })
})

describe('playResult', () => {
  it('returns the reveal of each filled row and the total, and nothing of the open one', async () => {
    const playId = await shown()
    await guess(db, as('ann'), { playId, idx: 0, ...pinOn(0) })
    await nextEntry(db, as('ann'), { playId })
    await guess(db, as('ann', later(40)), { playId, idx: 1, ...pinOn(1) })
    await nextEntry(db, as('ann', later(40)), { playId })

    const result = await playResult(db, as('ann', later(40)), { playId })

    expect(result).toMatchObject({
      roundNumber: 10,
      total: 1000,
      finished: false,
      guesses: [
        { idx: 0, name: 'Entry 0', points: 1000, grade: 'good', timedOut: false },
        { idx: 1, name: 'Entry 1', points: 0, grade: 'bad', timedOut: true },
      ],
    })
    expect(result.guesses).toHaveLength(2)
    // entry 2 is shown and unguessed
    expectNoLeak(result, 2)
    expect(JSON.stringify(result)).not.toContain('Entry 2')
  })

  it('grades a right country as close', async () => {
    const playId = await shown()

    // Rome is in Italy, not in Turin's region
    await guess(db, as('ann'), { playId, idx: 0, lat: 41.9, lon: 12.5 })

    expect(await playResult(db, as('ann'), { playId })).toMatchObject({
      guesses: [{ grade: 'close' }],
    })
  })

  it('is finished after the fifth guess', async () => {
    const playId = await shown()
    for (let idx = 0; idx < 5; idx++) {
      await nextEntry(db, as('ann'), { playId })
      await guess(db, as('ann'), { playId, idx, ...pinOn(idx) })
    }

    expect(await playResult(db, as('ann'), { playId })).toMatchObject({
      total: 5000,
      finished: true,
    })
    expect(await startRound(db, as('ann'), daily)).toEqual({ playId, idx: 5 })
  })

  it("refuses another user's play", async () => {
    const playId = await shown()

    await expect(playResult(db, as('bob'), { playId })).rejects.toThrow('play')
  })
})

describe('how a score compares', () => {
  /** Plays the whole round, pinning the first `right` entries on the spot and no others. */
  async function finish(userId: string, right: number) {
    const { playId } = await startRound(db, as(userId), daily)
    for (let idx = 0; idx < 5; idx++) {
      await nextEntry(db, as(userId), { playId })
      await guess(db, as(userId), { playId, idx, ...(idx < right ? pinOn(idx) : {}) })
    }
    return playId
  }

  const join = (...names: string[]) =>
    db.insert(user).values(names.map((id) => ({ id, name: id, email: `${id}@guest.invalid` })))

  const betterThan = async (playId: number) =>
    (await playResult(db, as('ann', later(60)), { playId })).betterThan

  it('is the share of the other players who scored less, rounded down', async () => {
    await join('cat', 'dan')
    const playId = await finish('ann', 2)
    await finish('bob', 0)
    await finish('cat', 2)
    await finish('dan', 1)

    // bob and dan scored less; cat scored the same
    expect(await betterThan(playId)).toBe(66)
  })

  it('is nothing with no other player to have finished', async () => {
    const playId = await finish('ann', 2)
    await shown('bob')

    expect(await betterThan(playId)).toBeNull()
  })

  it('leaves banned players out', async () => {
    await join('cat')
    const playId = await finish('ann', 2)
    await finish('bob', 0)
    await finish('cat', 5)
    await db.update(user).set({ banned: true }).where(eq(user.id, 'cat'))

    expect(await betterThan(playId)).toBe(100)
  })

  it('still counts a player who has since deleted their account', async () => {
    const playId = await finish('ann', 2)
    await finish('bob', 0)
    await db.delete(user).where(eq(user.id, 'bob'))

    expect(await betterThan(playId)).toBe(100)
  })

  it('is nothing while the round is unfinished', async () => {
    await finish('bob', 0)
    const playId = await shown()

    expect(await betterThan(playId)).toBeNull()
  })
})

describe('todayStatus', () => {
  it('is finished only after the fifth guess', async () => {
    expect(await todayStatus(db, as('ann'), daily)).toEqual({
      finished: false,
      roundNumber: 10,
      used: false,
    })
    const playId = await shown()
    expect(await todayStatus(db, as('ann'), daily)).toEqual({
      finished: false,
      roundNumber: 10,
      used: false,
    })
    for (let idx = 0; idx < 5; idx++) {
      await nextEntry(db, as('ann'), { playId })
      await guess(db, as('ann'), { playId, idx, ...pinOn(idx) })
    }

    expect(await todayStatus(db, as('ann'), daily)).toEqual({
      finished: true,
      roundNumber: 10,
      used: false,
    })
    expect(await todayStatus(db, as('bob'), daily)).toEqual({
      finished: false,
      roundNumber: 10,
      used: false,
    })
  })

  it('has no round number for a day without a round', async () => {
    const status = await todayStatus(db, as('ann', later(86_400)), { date: '2026-03-11' })

    expect(status).toEqual({ finished: false, roundNumber: null, used: false })
  })

  it('refuses a date that is not today anywhere on Earth', async () => {
    // at 12:00 UTC the days on Earth are 10 and 11 March
    for (const date of ['2026-03-09', '2026-03-12'])
      await expect(todayStatus(db, as('ann'), { date })).rejects.toThrow('not today anywhere')
    await expect(todayStatus(db, as('ann'), { date: 'tomorrow' })).rejects.toThrow()
    await expect(todayStatus(db, as('ann'), { date: '2026-03-11' })).resolves.toMatchObject({
      roundNumber: null,
    })
  })
})

describe('guess', () => {
  it('scores the pin on the server and returns the reveal', async () => {
    const playId = await shown()

    const reveal = await guess(db, as('ann', later(5)), { playId, idx: 0, ...pinOn(0) })

    expect(reveal).toEqual({
      idx: 0,
      answers: [{ lat: 45.070312, lon: 7.686856, c: 'Italy', r: 'Turin', city: 'Turin' }],
      points: 1000,
      grade: 'good',
      km: 0,
      matched: 'base',
      timedOut: false,
      total: 1000,
      crowd: null,
    })
    expect(await rows()).toMatchObject([
      { points: 1000, pinCountry: 'Italy', pinRegion: 'Turin', kmOff: 0, guessedAt: later(5) },
    ])
  })

  it('ignores points claimed by the client', async () => {
    const playId = await shown()

    const reveal = await guess(db, as('ann'), {
      playId,
      idx: 0,
      ...pinOn(1),
      points: 1000,
      total: 5000,
    })

    expect(reveal).toMatchObject({ points: 0, total: 0, grade: 'bad' })
    expect(await rows()).toMatchObject([{ points: 0 }])
  })

  it('scores 0 at 34 seconds', async () => {
    const playId = await shown()

    const reveal = await guess(db, as('ann', later(34)), { playId, idx: 0, ...pinOn(0) })

    expect(reveal).toMatchObject({ points: 0, timedOut: true, km: null, matched: null })
  })

  it('scores 0 and marks a timeout when there is no pin', async () => {
    const playId = await shown()

    const reveal = await guess(db, as('ann'), { playId, idx: 0 })

    expect(reveal).toMatchObject({ points: 0, timedOut: true })
    expect(await rows()).toMatchObject([{ points: 0, timedOut: true }])
  })

  it('refuses a second guess for one index', async () => {
    const playId = await shown()
    await guess(db, as('ann'), { playId, idx: 0, ...pinOn(1) })

    await expect(guess(db, as('ann'), { playId, idx: 0, ...pinOn(0) })).rejects.toThrow('already')
    expect(await rows()).toMatchObject([{ points: 0 }])
  })

  it('refuses an index that has not been shown', async () => {
    const playId = await shown()

    await expect(guess(db, as('ann'), { playId, idx: 1, ...pinOn(1) })).rejects.toThrow('shown')
  })

  it("refuses another user's play", async () => {
    const playId = await shown()

    await expect(guess(db, as('bob'), { playId, idx: 0 })).rejects.toThrow('play')
  })

  it('refuses a latitude without a longitude', async () => {
    const playId = await shown()

    await expect(guess(db, as('ann'), { playId, idx: 0, lat: 1 })).rejects.toThrow()
    expect(await rows()).toMatchObject([{ guessedAt: null }])
  })
})

describe('hint', () => {
  it('returns the country of the entry and no coordinates, region or city', async () => {
    const playId = await shown()

    const response = await hint(db, as('ann', later(5)), { playId, idx: 0 })

    expect(response).toEqual({ idx: 0, countries: ['Italy'], msLeft: 25000 })
    // the answer's own country is the hint; everything else about it, and later entries, stay out
    const text = JSON.stringify(response)
    for (const secret of [places[0]!.lat, places[0]!.lon, places[0]!.region, places[0]!.city]) {
      expect(text).not.toContain(String(secret))
    }
    expectNoLeak(response, 1)
    expect(await rows()).toMatchObject([{ idx: 0, hinted: true }])
  })

  it('returns both countries of a brand founded elsewhere', async () => {
    await db
      .update(entries)
      .set({
        originCity: 'Nairobi',
        originLat: places[2]!.lat,
        originLon: places[2]!.lon,
        originCountry: 'Kenya',
        originRegion: 'Nairobi',
      })
      .where(eq(entries.id, ids[0]!))
    const playId = await shown()

    const response = await hint(db, as('ann'), { playId, idx: 0 })

    expect(response).toMatchObject({ countries: ['Italy', 'Kenya'] })
  })

  it('refuses a second hint without Plus, and does not mark the entry', async () => {
    const playId = await shown()
    await hint(db, as('ann'), { playId, idx: 0 })
    await guess(db, as('ann'), { playId, idx: 0 })
    await nextEntry(db, as('ann'), { playId })

    await expect(hint(db, as('ann'), { playId, idx: 1 })).rejects.toThrow(OUT_OF_HINTS)

    expect(await rows()).toMatchObject([{ hinted: true }, { hinted: false }])
    expect(await db.select().from(plays)).toMatchObject([{ hintsUsed: 1 }])
  })

  it('grants a second hint in a round to a player with an entitlement', async () => {
    await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
    const playId = await shown()
    await hint(db, as('ann'), { playId, idx: 0 })
    await guess(db, as('ann'), { playId, idx: 0 })
    await nextEntry(db, as('ann'), { playId })

    expect(await hint(db, as('ann'), { playId, idx: 1 })).toMatchObject({
      countries: ['United States'],
    })
    expect(await db.select().from(plays)).toMatchObject([{ hintsUsed: 2 }])
  })

  it('spends one hint when two calls arrive together', async () => {
    const playId = await shown()

    const calls = await Promise.allSettled([
      hint(db, as('ann'), { playId, idx: 0 }),
      hint(db, as('ann'), { playId, idx: 0 }),
    ])

    expect(calls.map((c) => c.status)).toEqual(['fulfilled', 'fulfilled'])
    expect(await db.select().from(plays)).toMatchObject([{ hintsUsed: 1 }])
  })

  it('answers again for a hinted entry without spending anything', async () => {
    const playId = await shown()
    await hint(db, as('ann'), { playId, idx: 0 })

    const again = await hint(db, as('ann', later(10)), { playId, idx: 0 })

    expect(again).toMatchObject({ countries: ['Italy'], msLeft: 20000 })
    expect(await db.select().from(plays)).toMatchObject([{ hintsUsed: 1 }])
  })

  it('caps a right region at 500 points', async () => {
    const playId = await shown()
    await hint(db, as('ann'), { playId, idx: 0 })

    const answer = await guess(db, as('ann'), { playId, idx: 0, ...pinOn(0) })

    expect(answer).toMatchObject({ points: 500, grade: 'good', total: 500 })
    expect((await playResult(db, as('ann'), { playId })).guesses).toMatchObject([
      { points: 500, hinted: true, grade: 'good' },
    ])
  })

  it('scores a right region 1000 when no hint was taken', async () => {
    const playId = await shown()

    expect(await guess(db, as('ann'), { playId, idx: 0, ...pinOn(0) })).toMatchObject({
      points: 1000,
    })
  })

  it('refuses another player, an entry not shown, a guessed entry and a timed out one', async () => {
    const playId = await shown()

    await expect(hint(db, as('bob'), { playId, idx: 0 })).rejects.toThrow('play')
    await expect(hint(db, as('ann'), { playId, idx: 1 })).rejects.toThrow('not been shown')
    await expect(hint(db, as('ann', later(34)), { playId, idx: 0 })).rejects.toThrow('closed')
    await guess(db, as('ann'), { playId, idx: 0 })
    await expect(hint(db, as('ann'), { playId, idx: 0 })).rejects.toThrow('closed')
  })
})
