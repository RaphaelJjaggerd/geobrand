// Guest linking (PRD §3.6) against the real app: a guest signs in through each sign-in
// method's endpoints, and their plays, guesses and reports move to the account. Google
// itself is stubbed: only its token exchange is answered here.
import { fileURLToPath } from 'node:url'

import { sql } from 'drizzle-orm'
import { createServer, type Plugin, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { db } from '~/shared/db/client'
import { categories, entries, guesses, plays, reports, rounds, user } from '~/shared/db/schema'

import { googlePerson } from '../../../tests/setup/google-token-stub'

let server: ViteDevServer
let origin: string

beforeAll(async () => {
  process.env.TEST_MODE = '1'
  process.env.GOOGLE_CLIENT_ID = 'test-client-id'
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
  server = await createServer({
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
    plugins: [stubGoogle],
  })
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
  await db().execute(sql`delete from guesses`)
  await db().execute(sql`delete from plays`)
  await db().execute(sql`delete from reports`)
  await db().execute(sql`delete from rounds`)
  await db().execute(sql`delete from entries`)
  await db().execute(sql`delete from categories`)
  await db().execute(sql`delete from "user"`)
})

type Browser = ReturnType<typeof browser>

/** Keeps cookies and sends its origin, as far as auth cares. */
function browser() {
  const cookies = new Map<string, string>()
  return async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('origin', origin)
    headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await fetch(`${origin}${path}`, { ...init, headers, redirect: 'manual' })
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]!
      const at = pair.indexOf('=')
      cookies.set(pair.slice(0, at), pair.slice(at + 1))
    }
    return response
  }
}

const post = (request: Browser, path: string, body: object) =>
  request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

async function signedInId(request: Browser) {
  const session = (await (await request('/api/auth/get-session')).json()) as {
    user: { id: string }
  } | null
  return session!.user.id
}

async function becomeGuest(request: Browser) {
  expect((await post(request, '/api/auth/sign-in/anonymous', {})).status).toBe(200)
  return signedInId(request)
}

/** Asks for a link, reads it from the test mail route, opens it, and returns the account's id. */
async function signInWithLink(request: Browser, email: string) {
  const asked = await post(request, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
  expect(asked.status).toBe(200)
  const mail = await request(`/api/test/mail?to=${encodeURIComponent(email)}`)
  const { text } = (await mail.json()) as { text: string }
  // Better Auth builds the link with its default address.
  const url = new URL(text.match(/https?:\/\/\S+/)![0])
  expect((await request(`${url.pathname}${url.search}`)).status).toBe(302)
  return signedInId(request)
}

/**
 * The dev server runs server code in a worker, out of reach of this file's globals, so
 * auth.ts is made to import the stub there.
 */
const stubGoogle: Plugin = {
  name: 'stub-google',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/features/account/auth.ts')) return
    const stub = fileURLToPath(
      new URL('../../../tests/setup/google-token-stub.install.ts', import.meta.url),
    )
    return { code: `import ${JSON.stringify(stub.replaceAll('\\', '/'))};${code}`, map: null }
  },
}

/** Starts at Google's button and comes back to the callback with the code. */
async function backFromGoogle(request: Browser, code: string) {
  const asked = await post(request, '/api/auth/sign-in/social', {
    provider: 'google',
    callbackURL: '/',
  })
  expect(asked.status).toBe(200)
  const { url } = (await asked.json()) as { url: string }
  const state = new URL(url).searchParams.get('state')!
  const query = new URLSearchParams({ code, state })
  const back = await request(`/api/auth/callback/google?${query}`)
  expect(back.status).toBe(302)
  return back
}

/** Signs in through Google and returns the account's id. */
async function signInWithGoogle(request: Browser, email: string) {
  const back = await backFromGoogle(request, email)
  // a refused sign-in redirects too, to an error page
  expect(back.headers.get('location')).toBe('/')
  return signedInId(request)
}

async function seed() {
  await db().insert(categories).values({ slug: 'tech', name: 'Tech', sortOrder: 1 })
  const [first, second] = await db()
    .insert(entries)
    .values(
      ['First', 'Second'].map((name) => ({
        name,
        initials: name.slice(0, 1),
        kind: 'brand' as const,
        label: 'label',
        category: 'tech',
        tier: 1 as const,
        year: 2000,
        city: 'Nairobi',
        lat: -1.29,
        lon: 36.82,
        country: 'KE',
        region: 'Nairobi',
        status: 'live' as const,
      })),
    )
    .returning({ id: entries.id })
  const [one, two] = await db()
    .insert(rounds)
    .values(
      [1, 2].map((number) => ({
        number,
        date: `2026-01-0${number}`,
        entryIds: [first!.id, second!.id],
        source: 'auto' as const,
      })),
    )
    .returning({ id: rounds.id })
  return { entryIds: [first!.id, second!.id] as const, roundIds: [one!.id, two!.id] as const }
}

/** A daily play of the round with one guess; the total tells whose it was. */
async function playDaily(userId: string, roundId: number, entryId: number, total: number) {
  const at = new Date()
  const [play] = await db()
    .insert(plays)
    .values({ userId, roundId, mode: 'daily', startedAt: at, total, clientDate: '2026-01-01' })
    .returning({ id: plays.id })
  await db()
    .insert(guesses)
    .values({ playId: play!.id, userId, entryId, idx: 0, shownAt: at, points: total })
}

const report = (userId: string, entryId: number, note: string) =>
  db().insert(reports).values({ userId, entryId, reason: 'other', note, clientDate: '2026-01-01' })

const playRows = () =>
  db()
    .select({ userId: plays.userId, roundId: plays.roundId, total: plays.total })
    .from(plays)
    .orderBy(plays.roundId)

const guessRows = () =>
  db()
    .select({ userId: guesses.userId, points: guesses.points })
    .from(guesses)
    .orderBy(guesses.points)

const reportRows = () =>
  db()
    .select({ userId: reports.userId, entryId: reports.entryId, note: reports.note })
    .from(reports)
    .orderBy(reports.entryId)

const accounts = () => db().select({ id: user.id, nickname: user.nickname }).from(user)

describe.each([
  { method: 'magic link', signIn: signInWithLink, nickname: 'player' },
  { method: 'Google', signIn: signInWithGoogle, nickname: googlePerson.name },
])('guest linking by $method', ({ signIn, nickname }) => {
  it("moves a guest's daily play, its guesses and a report to the new account", async () => {
    const { entryIds, roundIds } = await seed()
    const request = browser()
    const guest = await becomeGuest(request)
    await playDaily(guest, roundIds[0], entryIds[0], 100)
    await report(guest, entryIds[0], 'from the guest')

    const account = await signIn(request, 'player@example.com')

    expect(account).not.toBe(guest)
    expect(await playRows()).toEqual([{ userId: account, roundId: roundIds[0], total: 100 }])
    expect(await guessRows()).toEqual([{ userId: account, points: 100 }])
    expect(await reportRows()).toEqual([
      { userId: account, entryId: entryIds[0], note: 'from the guest' },
    ])
    expect(await accounts()).toEqual([{ id: account, nickname }])
  }, 60000)

  it("keeps the account's row where both have the same round or report, and moves the rest", async () => {
    const { entryIds, roundIds } = await seed()
    const earlier = browser()
    const account = await signIn(earlier, 'player@example.com')
    await playDaily(account, roundIds[0], entryIds[0], 200)
    await report(account, entryIds[0], 'from the account')

    const request = browser()
    const guest = await becomeGuest(request)
    await playDaily(guest, roundIds[0], entryIds[0], 100)
    await playDaily(guest, roundIds[1], entryIds[1], 300)
    await report(guest, entryIds[0], 'from the guest')
    await report(guest, entryIds[1], 'only the guest')

    expect(await signIn(request, 'player@example.com')).toBe(account)

    expect(await playRows()).toEqual([
      { userId: account, roundId: roundIds[0], total: 200 },
      { userId: account, roundId: roundIds[1], total: 300 },
    ])
    expect(await guessRows()).toEqual([
      { userId: account, points: 200 },
      { userId: account, points: 300 },
    ])
    expect(await reportRows()).toEqual([
      { userId: account, entryId: entryIds[0], note: 'from the account' },
      { userId: account, entryId: entryIds[1], note: 'only the guest' },
    ])
  }, 60000)
})

describe('one account per email', () => {
  it('signs Google in to the account a magic link made', async () => {
    const account = await signInWithLink(browser(), 'player@example.com')

    expect(await signInWithGoogle(browser(), 'player@example.com')).toBe(account)

    expect(await accounts()).toEqual([{ id: account, nickname: 'player' }])
  }, 60000)

  it('does not sign Google in to it when Google has not verified the address', async () => {
    await signInWithLink(browser(), 'player@example.com')
    const request = browser()

    const back = await backFromGoogle(request, 'unverified:player@example.com')

    expect(back.headers.get('location')).toContain('error=account_not_linked')
    expect(await (await request('/api/auth/get-session')).json()).toBeNull()
  }, 60000)
})
