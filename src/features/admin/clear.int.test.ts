// Clear test data (card 11.0f): in the preview, the admin wipes the test players and what they did.
import { eq, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createDb } from '~/shared/db/client'
import {
  account,
  auditLog,
  contestDays,
  contestMembers,
  contestWinners,
  contests,
  dailyStats,
  dailyUsage,
  entitlements,
  entries,
  entryStats,
  guesses,
  launchMails,
  plays,
  reports,
  roomResults,
  rooms,
  rounds,
  session,
  settings,
  user,
} from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'

import { contestFixture } from '../../../tests/setup/contest-fixture'
import { adminActions, type AdminCaller } from './admin.server'

const cancelled = vi.hoisted(() => [] as string[])
vi.mock('~/shared/platform/stripe', async (original) => {
  const real = await original<typeof import('~/shared/platform/stripe')>()
  return {
    ...real,
    stripeApi: () => ({
      ...real.stubStripe().stripe,
      cancelSubscription: async (id: string) => void cancelled.push(id),
    }),
  }
})

const db = createDb(databaseUrl())
const fx = contestFixture(databaseUrl())
afterEach(async () => {
  // a report holds its entry, which the fixture removes
  await db.delete(reports)
  await fx.remove()
})
afterAll(async () => {
  await fx.end()
  await db.$client.end()
})

const now = new Date('2026-04-10T12:00:00Z')
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }
const clear = (caller = owner) => adminActions.clearTestData(db, caller, { confirm: 'CLEAR' })

let contestId: number

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, settings, rounds, rooms, entry_stats, daily_stats, plays restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin', ref: null },
    { id: 'ann', name: 'Ann', email: 'ann@example.com', role: 'user', ref: 'radio' },
    { id: 'guest', name: 'Guest', email: 'g@guest.invalid', role: 'user', isAnonymous: true },
  ])
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  clearSettingsCache()

  contestId = await fx.contest({
    code: 'CLEARME',
    firstDay: '2026-04-01',
    lastDay: '2026-04-07',
  })
  const { roundId, entryId } = await fx.round('2026-04-03', 34)
  const rows = [{ points: 100 }]
  for (const userId of ['owner', 'ann', 'guest'])
    await fx.play({ userId, roundId, entryId, rows, clientDate: '2026-04-03' })
  // a play left behind by an account deleted earlier
  await db
    .insert(plays)
    .values({ userId: null, mode: 'practice', startedAt: now, clientDate: '2026-04-10' })
  await fx.join(contestId, 'ann')
  await fx.join(contestId, 'owner')
  await fx.settle(contestId, '2026-04-03', [{ userId: 'ann', total: 100 }])

  const [room] = await db
    .insert(rooms)
    .values({ code: 'ABCD', hostId: 'ann', mode: 'brands', size: 4, roundSpec: {} as never })
    .returning()
  await db.insert(roomResults).values(
    ['ann', 'owner', null].map((userId, i) => ({
      roomId: room!.id,
      userId,
      nickname: 'n',
      total: 1,
      place: i + 1,
    })),
  )
  await db.insert(session).values([
    { id: 's-owner', userId: 'owner', token: 't-owner', expiresAt: now },
    { id: 's-ann', userId: 'ann', token: 't-ann', expiresAt: now },
  ])
  await db
    .insert(account)
    .values({ id: 'a-ann', userId: 'ann', accountId: 'ann', providerId: 'credential' })
  await db.insert(launchMails).values({ userId: 'ann' })
  await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
  await db.insert(dailyUsage).values({ userId: 'ann', date: '2026-04-03', practiceRounds: 1 })
  await db
    .insert(reports)
    .values({ entryId, userId: 'ann', reason: 'country', clientDate: '2026-04-03' })
  await db
    .insert(entryStats)
    .values({ entryId, plays: 3, countryPct: 100, regionPct: 100, updatedAt: now })
  await db.insert(dailyStats).values({
    date: '2026-04-03',
    players: 3,
    newPlayers: 3,
    plays: 3,
    finished: 3,
    signups: 1,
  })
  await db.insert(auditLog).values({
    adminId: 'owner',
    action: 'player.ban',
    target: 'user ann',
    before: { banned: false, banReason: null },
    after: { banned: true, banReason: 'Ann cheated' },
  })
})

/** How many rows each table that holds test data has. */
const testData = async () => ({
  users: await db.$count(user),
  plays: await db.$count(plays),
  guesses: await db.$count(guesses),
  roomResults: await db.$count(roomResults),
  sessions: await db.$count(session),
  accounts: await db.$count(account),
  launchMails: await db.$count(launchMails),
  entitlements: await db.$count(entitlements),
  dailyUsage: await db.$count(dailyUsage),
  reports: await db.$count(reports),
  entryStats: await db.$count(entryStats),
  dailyStats: await db.$count(dailyStats),
  joins: await db.$count(contestMembers),
  settledDays: await db.$count(contestDays),
  winners: await db.$count(contestWinners),
})

const seeded = {
  users: 3,
  plays: 4,
  guesses: 3,
  roomResults: 3,
  sessions: 2,
  accounts: 1,
  launchMails: 1,
  entitlements: 1,
  dailyUsage: 1,
  reports: 1,
  entryStats: 1,
  dailyStats: 1,
  joins: 2,
  settledDays: 1,
  winners: 1,
}

describe('clear test data', () => {
  it('leaves the admin and nothing anyone played or joined', async () => {
    expect(await testData()).toEqual(seeded)

    await clear()

    expect(await testData()).toEqual({
      ...Object.fromEntries(Object.keys(seeded).map((key) => [key, 0])),
      users: 1,
      // the admin stays signed in
      sessions: 1,
    })
    expect((await db.select().from(user))[0]!.id).toBe('owner')
  })

  it('keeps the entries, rounds, settings, contests, rooms and the change log', async () => {
    const kept = async () => ({
      entries: await db.select().from(entries),
      rounds: await db.select().from(rounds),
      settings: await db.select().from(settings),
      contests: await db.select().from(contests),
      rooms: (await db.select().from(rooms)).map((room) => room.code),
    })
    const before = await kept()

    await clear()

    expect(await kept()).toEqual(before)
    const bans = await db.select().from(auditLog).where(eq(auditLog.action, 'player.ban'))
    expect(bans).toHaveLength(1)
    // as when one account is deleted: the reason may name the player
    expect(bans[0]!.after).toEqual({ banned: true, banReason: null })
  })

  it('cancels a running subscription before its account goes', async () => {
    cancelled.length = 0
    await db
      .insert(entitlements)
      .values({ userId: 'guest', kind: 'monthly', provider: 'stripe', providerRef: 'sub_1' })

    await clear()

    expect(cancelled).toEqual(['sub_1'])
  })

  it('blanks a disqualify reason about an account it deletes', async () => {
    await db.insert(auditLog).values({
      adminId: 'owner',
      action: 'contest.disqualify',
      target: `contest ${contestId}`,
      before: { userId: 'guest', reason: null },
      after: { userId: 'guest', reason: 'Guest cheated' },
    })

    await clear()

    const [line] = await db.select().from(auditLog).where(eq(auditLog.action, 'contest.disqualify'))
    expect(line!.after).toEqual({ userId: 'guest', reason: null })
  })

  it('writes one change-log line with the counts and answers with them', async () => {
    const counts = {
      accounts: 2,
      plays: 4,
      roomResults: 3,
      contestJoins: 2,
      contestWinners: 1,
    }

    expect(await clear()).toEqual(counts)

    const lines = await db.select().from(auditLog).where(eq(auditLog.action, 'testdata.clear'))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ adminId: 'owner', target: 'test data', after: counts })
  })

  it('is refused after go-live, and deletes nothing', async () => {
    await db.update(settings).set({ json: { round1Date: '2026-03-01', preview: false } })
    clearSettingsCache()

    await expect(clear()).rejects.toThrow('The site is live')

    expect(await testData()).toEqual(seeded)
    const [line] = await db.select().from(auditLog).where(eq(auditLog.action, 'player.ban'))
    expect(line!.after).toEqual({ banned: true, banReason: 'Ann cheated' })
  })

  it('is refused for a player, and deletes nothing', async () => {
    await expect(clear({ userId: 'ann', role: 'user', now })).rejects.toThrow('Not allowed')

    expect(await testData()).toEqual(seeded)
  })

  it('is refused without the word', async () => {
    await expect(
      adminActions.clearTestData(db, owner, { confirm: 'clear' as never }),
    ).rejects.toThrow()

    expect(await testData()).toEqual(seeded)
  })
})
