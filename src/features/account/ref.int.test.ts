// Promoter links (PRD §3.15) against the real app: `?ref=` is remembered in a cookie from the
// first visit and saved on the account made later.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { db } from '~/shared/db/client'
import { plays, user } from '~/shared/db/schema'

import {
  openMailedLink,
  post,
  sessionUserId,
  signUp,
  startApp,
  type Browser,
} from '../../../tests/setup/auth-app'

let app: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  app = await startApp()
}, 60000)

afterAll(async () => {
  await app.close()
  await db().execute(sql`delete from plays`)
  await db().$client.end()
})

beforeEach(async () => {
  await db().execute(sql`delete from plays`)
  await db().execute(sql`delete from "user"`)
})

/** A page visit, as a browser makes one. */
const visit = (request: Browser, path: string) =>
  request(path, { headers: { accept: 'text/html' } })

const refCookie = (response: Response) =>
  response.headers.getSetCookie().find((cookie) => cookie.startsWith('ref=')) ?? null

const refOf = async (email: string) =>
  (await db().select({ ref: user.ref }).from(user).where(eq(user.email, email)))[0]?.ref

async function signUpByLink(request: Browser, email: string, open: Browser = request) {
  const asked = await post(request, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
  expect(asked.status).toBe(200)
  const opened = await openMailedLink(open, email)
  expect(opened.status).toBe(302)
  return opened
}

describe('the ref cookie', () => {
  it('keeps the first ref for 30 days', async () => {
    const request = app.browser()
    const first = refCookie(await visit(request, '/?ref=amina-2'))
    expect(first).toContain('ref=amina-2;')
    expect(first).toContain('Max-Age=2592000')
    expect(first).toContain('Path=/')
    expect(refCookie(await visit(request, '/?ref=brian'))).toBeNull()
  })

  it.each(['Amina', 'a_b', 'a%20b', 'x'.repeat(33), ''])('ignores ref=%s', async (value) => {
    expect(refCookie(await visit(app.browser(), `/?ref=${value}`))).toBeNull()
  })

  it('takes a ref of 32 characters', async () => {
    const name = 'x'.repeat(32)
    expect(refCookie(await visit(app.browser(), `/?ref=${name}`))).toContain(`ref=${name};`)
  })
})

describe('an account made after a ref visit', () => {
  it('carries the first ref, not a later one', async () => {
    const request = app.browser()
    await visit(request, '/?ref=amina')
    await visit(request, '/?ref=brian')
    await signUpByLink(request, 'new@example.com')
    expect(await refOf('new@example.com')).toBe('amina')
  })

  it('carries it through a guest and a password sign-up', async () => {
    const request = app.browser()
    await visit(request, '/?ref=amina')
    expect((await post(request, '/api/auth/sign-in/anonymous', {})).status).toBe(200)
    expect((await signUp(request, 'word@example.com', 'long enough words')).status).toBe(200)
    expect(await refOf('word@example.com')).toBe('amina')
  })

  it('carries it when the sign-in link opens in another browser, which then keeps it', async () => {
    const asking = app.browser()
    await visit(asking, '/?ref=amina')
    const mailApp = app.browser()
    const opened = await signUpByLink(asking, 'cross@example.com', mailApp)
    expect(await refOf('cross@example.com')).toBe('amina')
    // the page it lands on does not show the ref
    const back = new URL(opened.headers.get('location')!, 'http://x')
    expect(`${back.pathname}${back.search}`).toBe('/')
    expect(refCookie(opened)).toContain('ref=amina;')
  })

  it('has none without a ref visit, whatever the player sends', async () => {
    const request = app.browser()
    await signUpByLink(request, 'plain@example.com')
    expect(await refOf('plain@example.com')).toBeNull()
    await post(request, '/api/auth/update-user', { ref: 'amina' })
    expect(await refOf('plain@example.com')).toBeNull()
  })

  it('gives the earlier plays of the guest its ref', async () => {
    const request = app.browser()
    expect((await post(request, '/api/auth/sign-in/anonymous', {})).status).toBe(200)
    const guest = (await sessionUserId(request))!
    await db()
      .insert(plays)
      .values({ userId: guest, mode: 'practice', startedAt: new Date(), clientDate: '2026-01-02' })
    await visit(request, '/?ref=amina')
    await signUpByLink(request, 'later@example.com')
    const [play] = await db().select({ ref: plays.ref }).from(plays)
    expect(play!.ref).toBe('amina')
  })

  it('is not told its ref', async () => {
    const request = app.browser()
    await visit(request, '/?ref=amina')
    await signUpByLink(request, 'quiet@example.com')
    const session = await (await request('/api/auth/get-session')).json()
    expect(session.user.email).toBe('quiet@example.com')
    expect(session.user).not.toHaveProperty('ref')
  })

  it('keeps the ref it was made with at a later sign-in', async () => {
    const request = app.browser()
    await visit(request, '/?ref=amina')
    await signUpByLink(request, 'old@example.com')
    const other = app.browser()
    await visit(other, '/?ref=brian')
    await signUpByLink(other, 'old@example.com')
    expect(await refOf('old@example.com')).toBe('amina')
  })
})
