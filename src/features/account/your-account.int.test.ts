// Your account (PRD §3.6), nickname and delete, against the real app through the auth
// endpoints.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { db } from '~/shared/db/client'
import {
  account,
  auditLog,
  categories,
  dailyUsage,
  entitlements,
  entries,
  guesses,
  plays,
  reports,
  session,
  user,
} from '~/shared/db/schema'

import {
  openMailedLink,
  post,
  sessionUserId,
  startApp,
  type Browser,
} from '../../../tests/setup/auth-app'

let app: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  app = await startApp()
}, 60000)

afterAll(async () => {
  await app.close()
  await db().$client.end()
})

beforeEach(async () => {
  await db().execute(sql`delete from audit_log`)
  await db().execute(sql`delete from guesses`)
  await db().execute(sql`delete from plays`)
  await db().execute(sql`delete from reports`)
  await db().execute(sql`delete from entries`)
  await db().execute(sql`delete from categories`)
  await db().execute(sql`delete from verification`)
  await db().execute(sql`delete from "user"`)
})

/** Signs in by magic link and returns the account's id. */
async function signIn(request: Browser, email = 'player@example.com') {
  await post(request, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
  expect((await openMailedLink(request, email)).status).toBe(302)
  return (await sessionUserId(request))!
}

/** A play with one guess, and a report, all the user's. */
async function seedActivity(userId: string) {
  await db().insert(categories).values({ slug: 'tech', name: 'Tech', sortOrder: 1 })
  const [entry] = await db()
    .insert(entries)
    .values({
      name: 'First',
      initials: 'F',
      kind: 'brand',
      label: 'label',
      category: 'tech',
      tier: 1,
      year: 2000,
      city: 'Nairobi',
      lat: -1.29,
      lon: 36.82,
      country: 'KE',
      region: 'Nairobi',
      status: 'live',
    })
    .returning({ id: entries.id })
  const [play] = await db()
    .insert(plays)
    .values({ userId, mode: 'practice', startedAt: new Date(), clientDate: '2026-01-01' })
    .returning({ id: plays.id })
  await db()
    .insert(guesses)
    .values({ playId: play!.id, userId, entryId: entry!.id, idx: 0, shownAt: new Date() })
  await db()
    .insert(reports)
    .values({ userId, entryId: entry!.id, reason: 'other', clientDate: '2026-01-01' })
  await db().insert(entitlements).values({ userId, kind: 'lifetime', provider: 'admin' })
  await db().insert(dailyUsage).values({ userId, date: '2026-01-01', practiceRounds: 2 })
}

const nicknameOf = async (id: string) => {
  const [row] = await db().select({ nickname: user.nickname }).from(user).where(eq(user.id, id))
  return row?.nickname
}

describe('your account', () => {
  it('deletes the user, keeping plays and guesses with no user, and drops reports and entitlements', async () => {
    const request = app.browser()
    const id = await signIn(request)
    await seedActivity(id)

    expect((await post(request, '/api/auth/delete-user', {})).status).toBe(200)

    expect(await db().select().from(user)).toEqual([])
    expect(await db().select().from(account)).toEqual([])
    expect(await db().select({ userId: plays.userId }).from(plays)).toEqual([{ userId: null }])
    expect(await db().select({ userId: guesses.userId }).from(guesses)).toEqual([{ userId: null }])
    expect(await db().select().from(reports)).toEqual([])
    expect(await db().select().from(entitlements)).toEqual([])
    expect(await db().select().from(dailyUsage)).toEqual([])
    expect(await sessionUserId(request)).toBeNull()
  }, 60000)

  it('blanks the ban reason in the ban and unban rows when the player deletes their own account', async () => {
    const request = app.browser()
    const id = await signIn(request)
    const target = `user ${id}`
    await db()
      .insert(auditLog)
      .values([
        {
          action: 'player.ban',
          target,
          before: { banned: false, banReason: null },
          after: { banned: true, banReason: 'Ann Smith' },
        },
        {
          action: 'player.unban',
          target,
          before: { banned: true, banReason: 'Ann Smith' },
          after: { banned: false, banReason: null },
        },
      ])
    const again = app.browser()
    await signIn(again)

    expect((await post(again, '/api/auth/delete-user', {})).status).toBe(200)

    const rows = await db()
      .select({ action: auditLog.action, before: auditLog.before, after: auditLog.after })
      .from(auditLog)
      .where(eq(auditLog.target, `user ${id}`))
    expect(rows.map((r) => r.action).sort()).toEqual(['player.ban', 'player.unban'])
    expect(JSON.stringify(rows)).not.toContain('Ann Smith')
  }, 60000)

  it('blanks the disqualify reason of the player who deletes their own account, and only theirs', async () => {
    const request = app.browser()
    const id = await signIn(request)
    await db()
      .insert(auditLog)
      .values([
        {
          action: 'contest.disqualify',
          target: 'contest 7',
          before: { userId: id, reason: null },
          after: { userId: id, reason: 'Ann Smith cheated' },
        },
        {
          action: 'contest.disqualify',
          target: 'contest 7',
          before: { userId: 'other', reason: null },
          after: { userId: 'other', reason: 'Spam-2' },
        },
      ])

    expect((await post(request, '/api/auth/delete-user', {})).status).toBe(200)

    const rows = await db()
      .select({ before: auditLog.before, after: auditLog.after, target: auditLog.target })
      .from(auditLog)
      .where(eq(auditLog.action, 'contest.disqualify'))
    expect(rows).toHaveLength(2)
    expect(JSON.stringify(rows)).not.toContain('Ann Smith')
    expect(rows.map((r) => r.after)).toContainEqual({ userId: 'other', reason: 'Spam-2' })
  }, 60000)

  it('does not delete from a session over a day old', async () => {
    const request = app.browser()
    const id = await signIn(request)
    await db()
      .update(session)
      .set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })

    const refused = await post(request, '/api/auth/delete-user', {})

    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { code: string }).code).toBe('SESSION_EXPIRED')
    expect(await nicknameOf(id)).toBe('player')
  }, 60000)

  it('changes the nickname, trimmed, to one somebody else may have', async () => {
    const other = await signIn(app.browser(), 'other@example.com')
    const request = app.browser()
    const id = await signIn(request)

    const changed = await post(request, '/api/auth/update-user', { nickname: '  other ' })

    expect(changed.status).toBe(200)
    expect(await nicknameOf(id)).toBe('other')
    expect(await nicknameOf(other)).toBe('other')
  }, 60000)

  it('refuses a nickname that is blank or over 30 characters', async () => {
    const request = app.browser()
    const id = await signIn(request)

    for (const nickname of ['   ', 'x'.repeat(31), null])
      expect((await post(request, '/api/auth/update-user', { nickname })).status).toBe(400)

    expect(await nicknameOf(id)).toBe('player')
  }, 60000)
})
