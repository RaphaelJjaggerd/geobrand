// Email and password (PRD §3.6) against the real app, through the auth endpoints.
import { eq, like, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { db } from '~/shared/db/client'
import { user, verification } from '~/shared/db/schema'

import {
  lastMail,
  openMailedLink,
  post,
  sessionUserId,
  signIn,
  signUp,
  startApp,
  type Browser,
} from '../../../tests/setup/auth-app'

const email = 'player@example.com'
const password = 'first password'
const newPassword = 'second password'

let app: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  process.env.ADMIN_EMAILS = 'owner@example.com'
  app = await startApp()
}, 60000)

afterAll(async () => {
  await app.close()
  await db().$client.end()
})

beforeEach(async () => {
  await db().execute(sql`delete from verification`)
  await db().execute(sql`delete from "user"`)
})

const users = () =>
  db().select({ email: user.email, nickname: user.nickname, role: user.role }).from(user)

/** Signs up and opens the verification link, in a browser of its own. */
async function verifiedAccount(address = email) {
  const request = app.browser()
  expect((await signUp(request, address, password)).status).toBe(200)
  expect((await openMailedLink(request, address)).status).toBe(302)
  return request
}

const canSignIn = async (secret: string) => (await signIn(app.browser(), email, secret)).status

/** Asks for a reset link and returns the token in it. */
async function askForReset(request: Browser) {
  const asked = await post(request, '/api/auth/request-password-reset', {
    email,
    redirectTo: '/reset-password',
  })
  expect(asked.status).toBe(200)
  const { text } = await lastMail(request, email)
  return new URL(text.match(/https?:\/\/\S+/)![0]).pathname.split('/').at(-1)!
}

const reset = (token: string, secret: string) =>
  post(app.browser(), '/api/auth/reset-password', { token, newPassword: secret })

describe('email and password', () => {
  it('refuses a password sign-in until the email is verified', async () => {
    const request = app.browser()
    expect((await signUp(request, email, password)).status).toBe(200)
    expect(await sessionUserId(request)).toBeNull()

    const early = await signIn(request, email, password)
    expect(early.status).toBe(403)
    expect(((await early.json()) as { code: string }).code).toBe('EMAIL_NOT_VERIFIED')
    expect(await sessionUserId(request)).toBeNull()

    // the refused sign-in mailed a new link
    expect((await openMailedLink(request, email)).status).toBe(302)
    expect(await sessionUserId(request)).not.toBeNull()
    expect(await canSignIn(password)).toBe(200)
  }, 60000)

  it('tells whoever did not sign up to ignore the confirmation mail', async () => {
    const request = app.browser()
    expect((await signUp(request, email, password)).status).toBe(200)

    expect((await lastMail(request, email)).text).toContain(
      'If you did not create an account, ignore this email.',
    )
  }, 60000)

  it('refuses a wrong password', async () => {
    await verifiedAccount()
    const request = app.browser()

    expect((await signIn(request, email, 'not the password')).status).toBe(401)
    expect(await sessionUserId(request)).toBeNull()
  }, 60000)

  it('lets a reset link set a new password once', async () => {
    const signedIn = await verifiedAccount()
    const request = app.browser()
    await askForReset(request)
    const opened = await openMailedLink(request, email)
    const landed = new URL(opened.headers.get('location')!)
    expect(landed.pathname).toBe('/reset-password')
    const token = landed.searchParams.get('token')!

    expect((await reset(token, newPassword)).status).toBe(200)

    expect(await canSignIn(password)).toBe(401)
    expect(await canSignIn(newPassword)).toBe(200)
    // whoever was signed in with the old password is out
    expect(await sessionUserId(signedIn)).toBeNull()
    expect((await reset(token, 'third password')).status).toBe(400)
    expect(await canSignIn(newPassword)).toBe(200)
  }, 60000)

  it('refuses a reset link after it expires, an hour after it was sent', async () => {
    await verifiedAccount()
    const request = app.browser()
    const token = await askForReset(request)
    const isReset = like(verification.identifier, 'reset-password:%')
    const [sent] = await db().select().from(verification).where(isReset)
    const minutes = (sent!.expiresAt.getTime() - Date.now()) / 60000
    expect(minutes).toBeGreaterThan(59)
    expect(minutes).toBeLessThanOrEqual(60)

    // the hour passes
    await db()
      .update(verification)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(isReset)

    const opened = await openMailedLink(request, email)
    expect(opened.headers.get('location')).toContain('error=INVALID_TOKEN')
    expect((await reset(token, newPassword)).status).toBe(400)
    expect(await canSignIn(password)).toBe(200)
  }, 60000)

  it('changes the password only with the current one', async () => {
    const request = await verifiedAccount()
    const change = (currentPassword: string) =>
      post(request, '/api/auth/change-password', { currentPassword, newPassword })

    expect((await change('not the password')).status).toBe(400)
    expect(await canSignIn(password)).toBe(200)

    expect((await change(password)).status).toBe(200)
    expect(await canSignIn(newPassword)).toBe(200)
  }, 60000)

  it('makes no second user, and leaves the password, when the email already has one', async () => {
    await verifiedAccount()

    expect((await signUp(app.browser(), email, newPassword)).status).toBe(200)

    expect(await users()).toHaveLength(1)
    expect(await canSignIn(password)).toBe(200)
    expect(await canSignIn(newPassword)).toBe(401)
    expect((await lastMail(app.browser(), email)).subject).toBe('You already have an account')
  }, 60000)

  it('makes no second user, and adds no password, over a magic link account', async () => {
    const owner = app.browser()
    await post(owner, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
    await openMailedLink(owner, email)

    expect((await signUp(app.browser(), email, password)).status).toBe(200)

    expect(await users()).toHaveLength(1)
    expect(await canSignIn(password)).toBe(401)
  }, 60000)

  it("makes the owner's address admin once it is verified, not before", async () => {
    const owner = 'owner@example.com'
    const request = app.browser()
    await signUp(request, owner, password)
    expect(await users()).toEqual([{ email: owner, nickname: 'owner', role: 'user' }])

    await openMailedLink(request, owner)

    const [row] = await db().select({ role: user.role }).from(user).where(eq(user.email, owner))
    expect(row?.role).toBe('admin')
  }, 60000)
})
