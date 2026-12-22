// The Admin link on player pages (PRD §3.9): the server sends its address to admins only.
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { db } from '~/shared/db/client'

import { type Browser, openMailedLink, post, startApp } from './setup/auth-app'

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
  await db().execute(sql`delete from "user"`)
})

async function signInByLink(request: Browser, email: string) {
  await post(request, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
  await openMailedLink(request, email)
}

async function adminLink(request: Browser) {
  const response = await request('/api/admin-link')
  expect(response.status).toBe(200)
  // the answer is one account's own: nothing on the way may keep it for another
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  return response.json()
}

it('sends the address of Admin to an admin', async () => {
  const owner = app.browser()
  await signInByLink(owner, 'owner@example.com')
  expect(await adminLink(owner)).toEqual({ href: '/admin' })
})

it('sends no address to a player', async () => {
  const player = app.browser()
  await signInByLink(player, 'ann@example.com')
  expect(await adminLink(player)).toEqual({ href: null })
})

it('sends no address to a guest', async () => {
  const guest = app.browser()
  await post(guest, '/api/auth/sign-in/anonymous', {})
  expect(await adminLink(guest)).toEqual({ href: null })
})

it('sends no address to a signed-out visitor', async () => {
  expect(await adminLink(app.browser())).toEqual({ href: null })
})
