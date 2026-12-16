// Facebook sign-in behind its flag (PRD §2 D6, §3.6) against the real app. Facebook itself
// is stubbed (tests/setup/facebook-token-stub.ts).
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '~/shared/db/client'
import { settings, user } from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'

import {
  askProvider,
  backFromProvider,
  openMailedLink,
  post,
  sessionUserId,
  startApp,
  startProvider,
  stubProviders,
  type Browser,
} from '../../../tests/setup/auth-app'
import { facebookPerson } from '../../../tests/setup/facebook-token-stub'
import { offeredSignInMethods } from './sign-in-methods.server'

let app: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  process.env.FACEBOOK_CLIENT_ID = 'test-app-id'
  process.env.FACEBOOK_CLIENT_SECRET = 'test-app-secret'
  app = await startApp([stubProviders])
  // The first request makes Vite compile the auth code, which on a busy machine takes
  // longer than a flag wait. Asking for the session reads no setting, so nothing is cached.
  await sessionUserId(app.browser())
}, 60000)

afterAll(async () => {
  await app.close()
  await db().delete(settings)
  await db().$client.end()
})

beforeEach(async () => {
  await db().execute(sql`delete from "user"`)
})

async function writeFlag(on: boolean) {
  const json = { round1Date: '2026-01-01', flags: { facebook: on } }
  await db()
    .insert(settings)
    .values({ id: 1, json })
    .onConflictDoUpdate({ target: settings.id, set: { json } })
  clearSettingsCache()
}

/** Sets the flag and waits for the server, which keeps the settings for a few seconds. */
async function setFlag(on: boolean) {
  await writeFlag(on)
  await vi.waitFor(
    async () => {
      const asked = await askProvider(app.browser(), 'facebook')
      expect(asked.status).toBe(on ? 200 : 403)
    },
    { timeout: 10000, interval: 250 },
  )
}

const users = () =>
  db().select({ id: user.id, email: user.email, nickname: user.nickname }).from(user)

async function signInWithLink(request: Browser, email: string) {
  await post(request, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
  expect((await openMailedLink(request, email)).status).toBe(302)
  return (await sessionUserId(request))!
}

describe('with the flag off', () => {
  it('refuses to start a Facebook sign-in or to link Facebook', async () => {
    await setFlag(false)
    const request = app.browser()
    await post(request, '/api/auth/sign-in/anonymous', {})

    expect((await askProvider(request, 'facebook')).status).toBe(403)
    const link = await post(request, '/api/auth/link-social', {
      provider: 'facebook',
      callbackURL: '/',
    })
    expect(link.status).toBe(403)
  }, 60000)

  it('refuses the callback of a sign-in started while it was on', async () => {
    await setFlag(true)
    const request = app.browser()
    const state = await startProvider(request, 'facebook')
    await setFlag(false)

    const query = new URLSearchParams({ code: 'player@example.com', state })
    const back = await request(`/api/auth/callback/facebook?${query}`)

    expect(back.status).toBe(403)
    expect(await sessionUserId(request)).toBeNull()
    expect(await users()).toEqual([])
  }, 60000)
})

describe('with the flag on', () => {
  beforeEach(() => setFlag(true), 60000)

  it('creates a user at the callback', async () => {
    const request = app.browser()

    const back = await backFromProvider(request, 'facebook', 'player@example.com')

    expect(back.headers.get('location')).toBe('/')
    expect(await users()).toEqual([
      {
        id: await sessionUserId(request),
        email: 'player@example.com',
        nickname: facebookPerson.name,
      },
    ])
  }, 60000)

  it('signs in the existing user for a verified email that has an account', async () => {
    const account = await signInWithLink(app.browser(), 'player@example.com')
    const request = app.browser()

    await backFromProvider(request, 'facebook', 'player@example.com')

    expect(await sessionUserId(request)).toBe(account)
    expect(await users()).toHaveLength(1)
  }, 60000)

  it('does not sign in to it when Facebook does not report the email verified', async () => {
    await signInWithLink(app.browser(), 'player@example.com')
    const request = app.browser()

    const back = await backFromProvider(request, 'facebook', 'unverified:player@example.com')

    expect(back.headers.get('location')).toContain('error=account_not_linked')
    expect(await sessionUserId(request)).toBeNull()
  }, 60000)
})

describe('the Facebook button', () => {
  it('is offered only with the flag on and both keys set', async () => {
    const offered = async () => (await offeredSignInMethods()).facebook
    await writeFlag(false)
    expect(await offered()).toBe(false)

    await writeFlag(true)
    expect(await offered()).toBe(true)

    for (const key of ['FACEBOOK_CLIENT_ID', 'FACEBOOK_CLIENT_SECRET']) {
      vi.stubEnv(key, '')
      expect(await offered(), `without ${key}`).toBe(false)
      vi.unstubAllEnvs()
    }
  })
})
