// Admin Players (PRD §3.9): search, a player's plays and reports, ban, unban, delete.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import {
  auditLog,
  categories,
  contestMembers,
  contests,
  entries,
  plays,
  reports,
  rounds,
  session,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const now = new Date('2026-03-10T12:00:00Z')
const owner = { userId: 'owner', role: 'admin', now }
const at = (day: number) => new Date(Date.UTC(2026, 2, day))

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, guesses, plays, reports, entry_stats, entries, categories, rounds restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    {
      id: 'owner',
      name: '',
      email: 'owner@example.com',
      nickname: 'Boss',
      role: 'admin',
      createdAt: at(1),
    },
    { id: 'ann', name: '', email: 'ann@example.com', nickname: 'Rocket', createdAt: at(2) },
    { id: 'bea', name: '', email: 'bea_w@work.test', nickname: 'Bea', createdAt: at(3) },
    { id: 'gus', name: '', email: 'gus@guest.invalid', isAnonymous: true, createdAt: at(4) },
  ])
})

const found = async (search?: string) =>
  (await adminActions.players(db, owner, { search })).rows.map((row) => row.id)

describe('the player search', () => {
  it('lists accounts, newest first, and no guests', async () => {
    expect(await found()).toEqual(['bea', 'ann', 'owner'])
  })

  it('finds by part of an email, whatever the case', async () => {
    expect(await found('ANN@exa')).toEqual(['ann'])
  })

  it('finds by part of a nickname', async () => {
    expect(await found('ocke')).toEqual(['ann'])
  })

  it('reads _ and % as themselves', async () => {
    expect(await found('_')).toEqual(['bea'])
    expect(await found('%')).toEqual([])
  })

  it('gives one page of 50 and the total', async () => {
    await db.insert(user).values(
      Array.from({ length: 50 }, (_, i) => ({
        id: `p${i}`,
        name: '',
        email: `p${i}@many.test`,
        createdAt: at(5),
      })),
    )

    const first = await adminActions.players(db, owner, {})
    const second = await adminActions.players(db, owner, { page: 2 })

    expect([first.rows.length, first.total, second.rows.length]).toEqual([50, 53, 3])
  })

  it('says who is banned, and not once the ban has run out', async () => {
    await db.update(user).set({ banned: true }).where(eq(user.id, 'ann'))
    await db
      .update(user)
      .set({ banned: true, banExpires: at(9) })
      .where(eq(user.id, 'bea'))

    const { rows } = await adminActions.players(db, owner, {})

    expect(rows.map((row) => [row.id, row.banned])).toEqual([
      ['bea', false],
      ['ann', true],
      ['owner', false],
    ])
  })
})

/** An entry, a round, one finished daily play and one report each for ann and bea. */
async function seedActivity() {
  await db.insert(categories).values({ slug: 'tech', name: 'Tech', sortOrder: 1 })
  await db.insert(entries).values({
    name: 'Safaricom',
    initials: 'SA',
    kind: 'brand',
    label: 'Phones',
    category: 'tech',
    tier: 1,
    year: 1997,
    city: 'Nairobi',
    lat: -1.29,
    lon: 36.82,
    country: 'Kenya',
    region: 'Nairobi',
  })
  await db
    .insert(rounds)
    .values({ date: '2026-03-08', number: 8, entryIds: [1, 1, 1, 1, 1], source: 'auto' })
  for (const userId of ['ann', 'bea']) {
    await db.insert(plays).values({
      userId,
      roundId: 1,
      mode: 'daily',
      startedAt: at(8),
      finishedAt: at(8),
      total: userId === 'ann' ? 4200 : 100,
      clientDate: '2026-03-08',
    })
    await db.insert(reports).values({
      userId,
      entryId: 1,
      reason: 'country',
      note: `from ${userId}`,
      clientDate: '2026-03-08',
      createdAt: at(8),
    })
  }
}

describe('one player', () => {
  it('has their plays and reports, and nobody else’s', async () => {
    await seedActivity()
    await db
      .insert(plays)
      .values({ userId: 'ann', mode: 'practice', startedAt: at(9), clientDate: '2026-03-09' })

    const player = await adminActions.player(db, owner, { id: 'ann' })

    expect(player).toMatchObject({
      id: 'ann',
      email: 'ann@example.com',
      nickname: 'Rocket',
      admin: false,
      banned: false,
      joinedAt: '2026-03-02T00:00:00.000Z',
      playCount: 2,
    })
    expect(player.plays.map((play) => ({ ...play, id: undefined }))).toEqual([
      { date: '2026-03-09', mode: 'practice', roundNumber: null, total: 0, finished: false },
      { date: '2026-03-08', mode: 'daily', roundNumber: 8, total: 4200, finished: true },
    ])
    expect(player.reports.map((report) => ({ ...report, id: undefined }))).toEqual([
      {
        entryId: 1,
        entry: 'Safaricom',
        reason: 'country',
        note: 'from ann',
        status: 'open',
        createdAt: '2026-03-08T00:00:00.000Z',
      },
    ])
  })

  it('is refused when there is no such user', async () => {
    await expect(adminActions.player(db, owner, { id: 'nobody' })).rejects.toThrow('No such player')
  })
})

const logged = async () =>
  (await db.select().from(auditLog)).map(({ action, target, before, after }) => ({
    action,
    target,
    before,
    after,
  }))

const signedIn = (userId: string) =>
  db.insert(session).values({ id: `s-${userId}`, userId, token: `t-${userId}`, expiresAt: at(20) })
const sessions = async () => (await db.select().from(session)).map((row) => row.userId)

describe('ban and unban', () => {
  it('ban ends that player’s sessions only, and is logged', async () => {
    await signedIn('ann')
    await signedIn('bea')

    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: true })

    expect(await sessions()).toEqual(['bea'])
    expect(await logged()).toEqual([
      {
        action: 'player.ban',
        target: 'user ann',
        before: { banned: false, banReason: null },
        after: { banned: true, banReason: null },
      },
    ])
  })

  it('keeps the reason for the admin read, trimmed, and blank means none', async () => {
    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: true, reason: ' Abuse ' })
    await adminActions.setPlayerBan(db, owner, { id: 'bea', banned: true, reason: '   ' })

    expect((await adminActions.player(db, owner, { id: 'ann' })).banReason).toBe('Abuse')
    expect((await adminActions.player(db, owner, { id: 'bea' })).banReason).toBeNull()
    const { rows } = await adminActions.players(db, owner, {})
    expect(rows.map((row) => [row.id, row.banReason])).toEqual([
      ['bea', null],
      ['ann', 'Abuse'],
      ['owner', null],
    ])
  })

  it('a ban writes one audit row holding the reason, and an unban one row', async () => {
    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: true, reason: ' Abuse-7731 ' })

    expect(await logged()).toEqual([
      {
        action: 'player.ban',
        target: 'user ann',
        before: { banned: false, banReason: null },
        after: { banned: true, banReason: 'Abuse-7731' },
      },
    ])

    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: false })

    const rows = await logged()
    expect(rows).toHaveLength(2)
    expect(rows[1]).toEqual({
      action: 'player.unban',
      target: 'user ann',
      before: { banned: true, banReason: 'Abuse-7731' },
      after: { banned: false, banReason: null },
    })
  })

  it('an unban clears the reason, and a lapsed ban shows none', async () => {
    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: true, reason: 'Abuse' })
    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: false, reason: 'ignored' })
    await db
      .update(user)
      .set({ banned: true, banReason: 'Old', banExpires: at(9) })
      .where(eq(user.id, 'bea'))

    expect((await adminActions.player(db, owner, { id: 'ann' })).banReason).toBeNull()
    expect((await adminActions.player(db, owner, { id: 'bea' })).banReason).toBeNull()
  })

  it('unban lifts it, with no end date left over, and is logged', async () => {
    await db
      .update(user)
      .set({ banned: true, banReason: 'No reason', banExpires: at(20) })
      .where(eq(user.id, 'ann'))

    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: false })

    const [row] = await db.select().from(user).where(eq(user.id, 'ann'))
    expect(row).toMatchObject({ banned: false, banReason: null, banExpires: null })
    expect(await logged()).toEqual([
      {
        action: 'player.unban',
        target: 'user ann',
        before: { banned: true, banReason: 'No reason' },
        after: { banned: false, banReason: null },
      },
    ])
  })

  it('refuses an admin and a user who is not there, and logs nothing', async () => {
    await expect(
      adminActions.setPlayerBan(db, owner, { id: 'owner', banned: true }),
    ).rejects.toThrow('An admin cannot be banned or deleted')
    await expect(
      adminActions.setPlayerBan(db, owner, { id: 'nobody', banned: true }),
    ).rejects.toThrow('No such player')
    expect(await logged()).toEqual([])
  })
})

describe('delete', () => {
  it('removes the user, keeps their plays without them and drops their reports', async () => {
    await seedActivity()
    await signedIn('ann')

    await adminActions.deletePlayer(db, owner, { id: 'ann' })

    expect(await found()).toEqual(['bea', 'owner'])
    expect(await sessions()).toEqual([])
    expect((await db.select().from(plays)).map((p) => p.userId).sort()).toEqual(['bea', null])
    expect((await db.select().from(reports)).map((r) => r.userId)).toEqual(['bea'])
  })

  it('is logged without the email or nickname that were deleted', async () => {
    await adminActions.deletePlayer(db, owner, { id: 'ann' })

    expect(await logged()).toEqual([
      { action: 'player.delete', target: 'user ann', before: { banned: false }, after: null },
    ])
  })

  it('blanks the ban reason in the ban and unban rows, keeps the rows, and leaves other players alone', async () => {
    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: true, reason: 'Ann Smith' })
    await adminActions.setPlayerBan(db, owner, { id: 'ann', banned: false })
    await adminActions.setPlayerBan(db, owner, { id: 'bea', banned: true, reason: 'Spam-1' })

    await adminActions.deletePlayer(db, owner, { id: 'ann' })

    const rows = await logged()
    expect(rows.filter((r) => r.target === 'user ann')).toEqual([
      {
        action: 'player.ban',
        target: 'user ann',
        before: { banned: false, banReason: null },
        after: { banned: true, banReason: null },
      },
      {
        action: 'player.unban',
        target: 'user ann',
        before: { banned: true, banReason: null },
        after: { banned: false, banReason: null },
      },
      { action: 'player.delete', target: 'user ann', before: { banned: false }, after: null },
    ])
    expect(JSON.stringify(rows)).not.toContain('Ann Smith')
    expect(rows.find((r) => r.target === 'user bea')?.after).toEqual({
      banned: true,
      banReason: 'Spam-1',
    })
  })

  it('blanks the disqualify reason of the deleted player, keeps the row, and leaves others alone', async () => {
    try {
      const [made] = await db
        .insert(contests)
        .values({
          code: 'DQ1',
          partnerName: 'Cafe',
          prize: 'Coffee',
          country: 'KE',
          city: 'Nairobi',
          firstDay: '2026-03-01',
          lastDay: '2026-03-31',
          winnersPerDay: 1,
          claimDays: 3,
          terms: 'None',
        })
        .returning({ id: contests.id })
      const contestId = made!.id
      await db.insert(contestMembers).values([
        { contestId, userId: 'ann' },
        { contestId, userId: 'bea' },
      ])
      await adminActions.disqualifyMember(db, owner, {
        contestId,
        userId: 'ann',
        reason: 'Ann Smith cheated',
      })
      await adminActions.disqualifyMember(db, owner, { contestId, userId: 'bea', reason: 'Spam-2' })
      const rowsOf = async () =>
        (
          await db
            .select()
            .from(auditLog)
            .where(eq(auditLog.target, `contest ${contestId}`))
        ).sort((x, y) => x.id - y.id)
      const [annBefore, beaBefore] = await rowsOf()
      expect(JSON.stringify(annBefore!.after)).toContain('Ann Smith cheated')

      await adminActions.deletePlayer(db, owner, { id: 'ann' })

      const [annAfter, beaAfter] = await rowsOf()
      expect(annAfter!.action).toBe('contest.disqualify')
      expect(annAfter!.target).toBe(annBefore!.target)
      expect(annAfter!.createdAt).toEqual(annBefore!.createdAt)
      expect(annAfter!.before).toEqual({ ...(annBefore!.before as object), reason: null })
      expect(annAfter!.after).toEqual({ ...(annBefore!.after as object), reason: null })
      expect(JSON.stringify(annAfter)).not.toContain('Ann Smith')
      expect(beaAfter).toEqual(beaBefore)
      expect((beaAfter!.after as { reason: string }).reason).toBe('Spam-2')
    } finally {
      await db.delete(contests).where(eq(contests.code, 'DQ1'))
    }
  })

  it('refuses an admin and a user who is not there', async () => {
    await expect(adminActions.deletePlayer(db, owner, { id: 'owner' })).rejects.toThrow(
      'An admin cannot be banned or deleted',
    )
    await expect(adminActions.deletePlayer(db, owner, { id: 'nobody' })).rejects.toThrow(
      'No such player',
    )
    expect(await found()).toEqual(['bea', 'ann', 'owner'])
  })
})
