import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { eq, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from '~/core/settings'
import { createDb } from '~/shared/db/client'
import {
  auditLog,
  categories,
  entitlements,
  entries,
  reports,
  rounds,
  settings,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { contestFixture } from '../../../tests/setup/contest-fixture'
import { adminActions, audited, type AdminCaller } from './admin.server'

// uploads from these tests go to a folder of their own
process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), 'geobrand-admin-'))

const db = createDb(databaseUrl())
const fx = contestFixture(databaseUrl())
afterEach(() => fx.remove())
afterAll(async () => {
  await fx.end()
  await db.$client.end()
})

const now = new Date('2026-03-10T12:00:00Z')
const as = (userId: string, role: string): AdminCaller => ({ userId, role, now })

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, entitlements, settings, entries, categories, rounds, reports restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
    { id: 'ann', name: 'Ann', email: 'ann@example.com', role: 'user' },
    { id: 'guest', name: 'Guest', email: 'g@guest.invalid', role: 'user', isAnonymous: true },
  ])
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
  // entry 1, for the actions that take an entry
  await db.insert(entries).values({
    name: 'Safaricom',
    initials: 'SA',
    kind: 'brand',
    label: 'Phones',
    category: 'food',
    tier: 1,
    year: 1997,
    city: 'Nairobi',
    lat: -1.29,
    lon: 36.82,
    country: 'Kenya',
    region: 'Nairobi',
  })
  // saveContest makes this one
  fx.expectCode('SECOND')
  // a contest with a member and a settled winner, for the contest actions
  const contestId = await fx.contest({
    code: 'FIRST',
    prize: 'A voucher',
    firstDay: '2026-04-01',
    lastDay: '2026-04-07',
    winnersPerDay: 1,
    terms: 'Free entry',
  })
  await fx.join(contestId, 'ann', { at: now })
  await fx.settle(contestId, '2026-04-03', [{ userId: 'ann', total: 900 }])
  samples.contestResults = { contestId }
  samples.disqualifyMember = { contestId, userId: 'ann', reason: 'cheated' }
  samples.setWinnerPrize = { contestId, userId: 'ann', prize: 'A voucher' }
  samples.uploadContestLogo = { ...(samples.uploadContestLogo as object), id: contestId }
  // a Plus given by hand, for revokePlus
  await db.insert(entitlements).values({ userId: 'ann', kind: 'lifetime', provider: 'admin' })
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01', timerSeconds: 30 } })
  // an open report on entry 1, for rejectReport
  await db.insert(reports).values({
    entryId: 1,
    userId: 'ann',
    reason: 'country',
    clientDate: '2026-03-10',
  })
  // a locked round on a day the admin may change, for the actions that take a day
  await db.insert(rounds).values({
    date: '2026-03-15',
    number: 15,
    entryIds: [101, 102, 103, 104, 105],
    source: 'auto',
    locked: true,
  })
})

const settingsJson = async () => (await db.select().from(settings))[0]!.json
// what each action is called with when it takes input; the others are called with none
const samples: Record<string, unknown> = {
  addCategory: { name: 'Fashion' },
  renameCategory: { id: 1, name: 'Eating' },
  orderCategories: { ids: [1] },
  entry: { id: 1 },
  saveEntry: {
    name: 'Skyr',
    kind: 'brand',
    label: 'Dairy',
    category: 'food',
    tier: 3,
    year: 1990,
    city: 'Reykjavik',
    lat: 64.15,
    lon: -21.94,
    country: 'Iceland',
  },
  setEntryStatus: { id: 1, status: 'hidden' },
  importEntries: { csv: 'name\n' },
  saveContest: {
    code: 'SECOND',
    partnerName: 'Java House',
    prize: 'A voucher',
    country: 'KE',
    city: 'Nairobi',
    firstDay: '2026-04-01',
    lastDay: '2026-04-07',
    winnersPerDay: 2,
    claimDays: 14,
    terms: 'Free entry',
  },
  contestResults: { contestId: 1 },
  disqualifyMember: { contestId: 1, userId: 'ann', reason: 'cheated' },
  setWinnerPrize: { contestId: 1, userId: 'ann', prize: 'A voucher' },
  uploadContestLogo: {
    id: 1,
    contentType: 'image/png',
    data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64'),
  },
  uploadLogo: {
    id: 1,
    contentType: 'image/png',
    data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64'),
  },
  removeLogo: { id: 1 },
  setLogoHidden: { id: 1, hidden: true },
  swapEntry: { date: '2026-03-15', idx: 0, entryId: 1 },
  lockRound: { date: '2026-03-15', locked: false },
  regenerateRound: { date: '2026-03-15' },
  fixEntry: { id: 1 },
  rejectReport: { reportId: 1 },
  requestFactcheck: {},
  requestFacts: {},
  saveSettings: DEFAULT_SETTINGS,
  player: { id: 'ann' },
  setPlayerBan: { id: 'ann', banned: true },
  deletePlayer: { id: 'ann' },
  payments: {},
  playerPlus: { id: 'ann' },
  grantPlus: { userId: 'ann', kind: 'lifetime' },
  revokePlus: { id: 1 },
  closeRoom: { id: 1 },
  goLiveNow: {},
  clearTestData: { confirm: 'CLEAR' },
}
const logRows = () => db.select().from(auditLog)

describe('the admin role guard', () => {
  // every action in the registry, called by someone who is not an admin
  const refused = [
    ['a player', 'ann', 'user'],
    ['a guest', 'guest', 'user'],
    ['a user with no role', 'ann', ''],
    ['a role that only looks like admin', 'ann', 'Admin'],
  ] as const

  for (const [action, run] of Object.entries(adminActions)) {
    for (const [who, id, role] of refused) {
      it(`${action} refuses ${who}`, async () => {
        await expect(run(db, as(id, role), samples[action] as never)).rejects.toThrow('Not allowed')
      })
    }

    it(`${action} answers the admin`, async () => {
      // a change answers with nothing, so the check is that it does not refuse
      await run(db, as('owner', 'admin'), samples[action] as never)
    })
  }

  it('has a server function for every action, and none that skips them', () => {
    const dir = 'src/features/admin'
    const files = readdirSync(dir)
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.ts$/.test(name))
      .map((name) => [name, readFileSync(`${dir}/${name}`, 'utf8')] as const)

    // every server function in the feature sits in functions.ts ...
    for (const [name, source] of files) {
      if (name !== 'functions.ts') expect(source, name).not.toMatch(/createServerFn\b/)
    }

    // ... and each handler makes exactly one call to an action, so it cannot reach db or audited
    const source = files.find(([name]) => name === 'functions.ts')![1]
    const handlers = source.split(/createServerFn\(/).slice(1)
    const used = handlers.map((handler) => {
      const calls = [...handler.matchAll(/adminActions\.(\w+)\(/g)].map((match) => match[1])
      expect(calls, handler).toHaveLength(1)
      expect(handler).not.toMatch(
        /\baudited\(|\bdb\(\)\.|\.select\(|\.insert\(|\.update\(|\.delete\(/,
      )
      return calls[0]
    })
    expect(used.sort()).toEqual(Object.keys(adminActions).sort())
  })

  it('me names the admin who asks', async () => {
    expect(await adminActions.me(db, as('owner', 'admin'))).toMatchObject({
      email: 'owner@example.com',
    })
  })
})

describe('audited changes', () => {
  const setTimer = (caller: AdminCaller, seconds: number) =>
    audited(db, caller, {
      action: 'settings.timer',
      target: 'settings',
      read: async (tx) => (await tx.select().from(settings))[0]!.json,
      write: (tx) =>
        tx
          .update(settings)
          .set({ json: sql`jsonb_set(json, '{timerSeconds}', ${seconds}::text::jsonb)` })
          .where(eq(settings.id, 1)),
    })

  it('writes the state before and after, and who did it', async () => {
    await setTimer(as('owner', 'admin'), 45)

    expect(await settingsJson()).toMatchObject({ timerSeconds: 45 })
    const [row] = await logRows()
    expect(row).toMatchObject({
      adminId: 'owner',
      action: 'settings.timer',
      target: 'settings',
      before: { round1Date: '2026-03-01', timerSeconds: 30 },
      after: { round1Date: '2026-03-01', timerSeconds: 45 },
    })
  })

  it('changes nothing and writes nothing for someone who is not an admin', async () => {
    await expect(setTimer(as('ann', 'user'), 45)).rejects.toThrow('Not allowed')

    expect(await settingsJson()).toMatchObject({ timerSeconds: 30 })
    expect(await logRows()).toEqual([])
  })

  it('writes no row when the change fails, and keeps the change out when the log fails', async () => {
    await expect(
      audited(db, as('owner', 'admin'), {
        action: 'settings.break',
        target: 'settings',
        read: async () => null,
        write: async (tx) => {
          await tx.update(settings).set({ json: { round1Date: 'changed' } })
          throw new Error('the change failed')
        },
      }),
    ).rejects.toThrow('the change failed')
    expect(await settingsJson()).toMatchObject({ round1Date: '2026-03-01' })
    expect(await logRows()).toEqual([])

    // an admin id that is not a user makes the log insert fail after the change was made
    await expect(setTimer(as('missing', 'admin'), 99)).rejects.toThrow()
    expect(await settingsJson()).toMatchObject({ timerSeconds: 30 })
  })

  it('shows the log newest first with the admin who made each change', async () => {
    await setTimer(as('owner', 'admin'), 40)
    await setTimer(as('owner', 'admin'), 50)

    const rows = await adminActions.auditLog(db, as('owner', 'admin'))

    expect(rows.map((row) => [row.admin, row.after])).toEqual([
      ['owner@example.com', { round1Date: '2026-03-01', timerSeconds: 50 }],
      ['owner@example.com', { round1Date: '2026-03-01', timerSeconds: 40 }],
    ])
    expect(rows[0]!.createdAt).toMatch(/^\d{4}-\d\d-\d\dT/)
  })

  it('keeps the history when the admin account is deleted', async () => {
    await setTimer(as('owner', 'admin'), 40)
    await db.delete(user).where(eq(user.id, 'owner'))

    const [row] = await logRows()
    expect(row).toMatchObject({ adminId: null, action: 'settings.timer' })
  })
})
