// The owner's magic link (PRD §3.6, §3.9) against the real app: Vite's dev server, the
// test database, the mail read back through the test-only route.
import { sql } from 'drizzle-orm'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { db } from '~/shared/db/client'

let server: ViteDevServer
let origin: string

beforeAll(async () => {
  process.env.TEST_MODE = '1'
  process.env.RESEND_API_KEY = '' // mail stays local, whatever key a .env holds
  process.env.ADMIN_EMAILS = ' Owner@Example.com '
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  const address = server.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('dev server has no port')
  origin = `http://127.0.0.1:${address.port}`
}, 60000)

afterAll(async () => {
  await server.close()
  await db().$client.end()
})

beforeEach(async () => {
  await db().execute(sql`delete from "user"`)
})

/** The link in a mail, moved to the test server: Better Auth builds it with its default address. */
async function linkIn(mail: Response) {
  const { text } = (await mail.json()) as { text: string }
  const url = new URL(text.match(/https?:\/\/\S+/)![0])
  return `${origin}${url.pathname}${url.search}`
}

/** Asks for a link, reads it from the test mail route, opens it, and returns the session. */
async function signInWithLink(email: string) {
  const asked = await fetch(`${origin}/api/auth/sign-in/magic-link`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email, callbackURL: '/admin' }),
  })
  expect(asked.status).toBe(200)

  const mail = await fetch(`${origin}/api/test/mail?to=${encodeURIComponent(email)}`)
  expect(mail.status).toBe(200)
  const link = await linkIn(mail)

  const opened = await fetch(link, { redirect: 'manual', headers: { origin } })
  const cookie = opened.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  const session = await fetch(`${origin}/api/auth/get-session`, { headers: { cookie } })
  return { opened, cookie, session: (await session.json()) as { user: { role: string } } | null }
}

describe('admin sign-in', () => {
  it('gives an address in ADMIN_EMAILS the admin role, whatever its case', async () => {
    const { opened, session } = await signInWithLink('OWNER@example.com')

    expect(opened.status).toBe(302)
    expect(session?.user.role).toBe('admin')
    const [row] = await db().execute(sql`select role, email_verified from "user"`)
    expect(row).toMatchObject({ role: 'admin', email_verified: true })
  }, 60000)

  // the owner signed in once before their address was in ADMIN_EMAILS, so the account exists as
  // a verified player; the next sign-in must make it admin (production, 2026-12-15). The address
  // is listed by the server already: the account is made a player by hand, as it was then.
  it('makes an existing player account admin at its next sign-in once the address is listed', async () => {
    await signInWithLink('owner@example.com')
    await db().execute(sql`update "user" set role = 'user'`)

    const { session } = await signInWithLink('owner@example.com')

    expect(session?.user.role).toBe('admin')
    const [row] = await db().execute(sql`select role from "user"`)
    expect(row).toMatchObject({ role: 'admin' })
  }, 60000)

  it('gives any other address the user role', async () => {
    const { session } = await signInWithLink('player@example.com')

    expect(session?.user.role).toBe('user')
  })

  it('a link works once', async () => {
    await fetch(`${origin}/api/auth/sign-in/magic-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'owner@example.com', callbackURL: '/admin' }),
    })
    const mail = await fetch(`${origin}/api/test/mail?to=owner@example.com`)
    const link = await linkIn(mail)

    await fetch(link, { redirect: 'manual', headers: { origin } })
    const again = await fetch(link, { redirect: 'manual', headers: { origin } })

    expect(again.headers.getSetCookie()).toEqual([])
  })

  it('the test mail route has nothing for an address that was sent no link', async () => {
    const response = await fetch(`${origin}/api/test/mail?to=nobody@example.com`)

    expect(response.status).toBe(404)
  })
})
