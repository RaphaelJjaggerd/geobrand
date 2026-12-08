// Guests (PRD §3.2) against the real app: Vite's dev server and the test database.
import { sql } from 'drizzle-orm'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { createEnsureGuest, createGuestClient } from '~/features/account'
import { db } from '~/shared/db/client'

let server: ViteDevServer
let origin: string

beforeAll(async () => {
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

// Sessions and accounts go with their user.
beforeEach(async () => {
  await db().execute(sql`delete from "user"`)
})

async function rows() {
  const [row] = await db().execute(
    sql`select (select count(*)::int from "user") as users,
          (select count(*)::int from session) as sessions`,
  )
  return row
}

/** A browser as far as auth cares: keeps cookies, sends its origin, records calls. */
function browser() {
  const cookies = new Map<string, string>()
  const calls: string[] = []
  const fetchWithCookies = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    request.headers.set('origin', origin)
    if (cookies.size) {
      request.headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '))
    }
    calls.push(new URL(request.url).pathname)
    const response = await fetch(request)
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]!
      const at = pair.indexOf('=')
      cookies.set(pair.slice(0, at), pair.slice(at + 1))
    }
    return response
  }
  const client = createGuestClient({
    baseURL: origin,
    fetchOptions: { customFetchImpl: fetchWithCookies },
  })
  const signIns = () => calls.filter((path) => path === '/api/auth/sign-in/anonymous').length
  return { client, ensureGuest: createEnsureGuest(client), signIns }
}

describe('guests', () => {
  test('a page request with no cookie creates no user', async () => {
    const response = await fetch(origin, { headers: { accept: 'text/html' } })

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('GeoBrand')
    expect(await rows()).toEqual({ users: 0, sessions: 0 })
  }, 60000)

  test('anonymous sign-in creates a user and a session', async () => {
    const { client, ensureGuest } = browser()

    await ensureGuest()

    expect(await rows()).toEqual({ users: 1, sessions: 1 })
    const { data } = await client.getSession()
    expect(data?.user).toMatchObject({ isAnonymous: true, nickname: null })
  })

  test('with a session the client does not sign in again', async () => {
    const { ensureGuest, signIns } = browser()

    await ensureGuest()
    await ensureGuest()

    expect(signIns()).toBe(1)
    expect(await rows()).toEqual({ users: 1, sessions: 1 })
  })

  test('calls made while the first sign-in is running share it', async () => {
    const { ensureGuest, signIns } = browser()

    await Promise.all([ensureGuest(), ensureGuest()])

    expect(signIns()).toBe(1)
    expect(await rows()).toEqual({ users: 1, sessions: 1 })
  })
})
