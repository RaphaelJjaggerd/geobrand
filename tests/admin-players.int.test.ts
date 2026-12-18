// A ban against the real app (PRD §3.6, §3.9): the admin's action, then what the banned
// player's browser can still do.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { adminActions } from '~/features/admin/admin.server'
import { nextEntry, startRound } from '~/features/play/plays.server'
import { leaderboard } from '~/features/stats/stats.server'
import { db } from '~/shared/db/client'
import { clearSettingsCache } from '~/shared/db/settings'
import { categories, entries, plays, rounds, settings, user } from '~/shared/db/schema'

import { openMailedLink, post, sessionUserId, startApp, type Browser } from './setup/auth-app'

let app: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  app = await startApp()
}, 60000)

afterAll(async () => {
  await app.close()
  await db().$client.end()
})

const today = () => new Date().toISOString().slice(0, 10)
let roundId: number

beforeEach(async () => {
  await db().execute(
    sql`truncate audit_log, guesses, plays, reports, entry_stats, entries, categories, rounds, settings restart identity cascade`,
  )
  await db().execute(sql`delete from verification`)
  await db().execute(sql`delete from "user"`)
  // the ban's last step plays as a guest, which the preview would refuse
  await db()
    .insert(settings)
    .values({ id: 1, json: { round1Date: '2026-03-01', preview: false } })
  clearSettingsCache()

  await db().insert(categories).values({ slug: 'tech', name: 'Tech', sortOrder: 1 })
  const made = await db()
    .insert(entries)
    .values(
      [1, 2, 3, 4, 5].map((n) => ({
        name: `Entry ${n}`,
        initials: 'E',
        kind: 'brand' as const,
        label: 'label',
        category: 'tech',
        tier: 1 as const,
        year: 2000,
        city: 'Nairobi',
        lat: -1.29,
        lon: 36.82,
        country: 'Kenya',
        region: 'Nairobi',
      })),
    )
    .returning({ id: entries.id })
  const [round] = await db()
    .insert(rounds)
    .values({ date: today(), number: 1, entryIds: made.map((e) => e.id), source: 'auto' })
    .returning({ id: rounds.id })
  roundId = round!.id
})

/** Signs in by magic link and returns the account's id. */
async function signIn(request: Browser, email: string) {
  await post(request, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
  expect((await openMailedLink(request, email)).status).toBe(302)
  return (await sessionUserId(request))!
}

async function makeAdmin() {
  const request = app.browser()
  const id = await signIn(request, 'boss@example.com')
  await db().update(user).set({ role: 'admin' }).where(eq(user.id, id))
  return { request, caller: { userId: id, role: 'admin', now: new Date() } }
}

const boardNames = async (userId: string) => {
  const { top } = await leaderboard(db(), { userId, now: new Date() }, { date: today() })
  return top.map((row) => row.nickname)
}

describe('a banned player', () => {
  it('drops off the leaderboard and is signed out, but can still play as a guest', async () => {
    const { caller } = await makeAdmin()
    const request = app.browser()
    const id = await signIn(request, 'cheat@example.com')
    await db().insert(plays).values({
      userId: id,
      roundId,
      mode: 'daily',
      startedAt: new Date(),
      finishedAt: new Date(),
      total: 5000,
      clientDate: today(),
    })
    expect(await boardNames(id)).toEqual(['cheat'])

    await adminActions.setPlayerBan(db(), caller, { id, banned: true })

    expect(await boardNames(id)).toEqual([])
    expect(await sessionUserId(request)).toBeNull()

    // the same browser, as the app does it when it finds no session
    expect((await post(request, '/api/auth/sign-in/anonymous', {})).status).toBe(200)
    const guest = (await sessionUserId(request))!
    expect(guest).not.toBe(id)
    const playing = { userId: guest, now: new Date() }
    const { playId } = await startRound(
      db(),
      { ...playing, ipCountry: null },
      { mode: 'daily', date: today() },
    )
    expect(await nextEntry(db(), playing, { playId })).toMatchObject({ idx: 0 })
  }, 60000)

  it('cannot sign back in to the account until unbanned', async () => {
    const { caller } = await makeAdmin()
    const id = await signIn(app.browser(), 'cheat@example.com')
    await adminActions.setPlayerBan(db(), caller, { id, banned: true })

    const banned = app.browser()
    await post(banned, '/api/auth/sign-in/magic-link', {
      email: 'cheat@example.com',
      callbackURL: '/',
    })
    await openMailedLink(banned, 'cheat@example.com')
    expect(await sessionUserId(banned)).toBeNull()

    await adminActions.setPlayerBan(db(), caller, { id, banned: false })
    expect(await signIn(app.browser(), 'cheat@example.com')).toBe(id)
  }, 60000)

  it('does not hand the ban reason to the player in their own session', async () => {
    const { caller } = await makeAdmin()
    const id = await signIn(app.browser(), 'cheat@example.com')
    await adminActions.setPlayerBan(db(), caller, { id, banned: true, reason: 'Leak-4242' })
    await adminActions.setPlayerBan(db(), caller, { id, banned: false })

    const request = app.browser()
    expect(await signIn(request, 'cheat@example.com')).toBe(id)
    const body = await (await request('/api/auth/get-session')).text()
    expect(body).toContain('cheat@example.com')
    expect(body).not.toContain('Leak-4242')
  }, 60000)
})

describe("the auth library's own admin endpoints", () => {
  // they would change users with no audit row (PRD §3.9)
  it('are not there, even for an admin', async () => {
    const { request } = await makeAdmin()
    const id = await signIn(app.browser(), 'player@example.com')

    for (const path of ['ban-user', 'unban-user', 'remove-user', 'set-role', 'impersonate-user'])
      expect((await post(request, `/api/auth/admin/${path}`, { userId: id })).status, path).toBe(
        404,
      )
    expect((await request('/api/auth/admin/list-users')).status).toBe(404)

    const [row] = await db().select().from(user).where(eq(user.id, id))
    expect(row).toMatchObject({ banned: false, role: 'user' })
  }, 60000)
})
