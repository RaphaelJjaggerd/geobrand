// Every auth email through Resend (PRD §2 D7): the real auth handler, with Resend's API stubbed.
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '~/shared/db/client'

import { auth } from './auth'

const email = 'player@example.com'
const password = 'first password'
const origin = 'http://localhost:3000'

type Sent = { from: string; to: string; subject: string; text: string }

let sent: Sent[]
let answer: () => Response

beforeEach(async () => {
  await db().execute(sql`delete from verification`)
  await db().execute(sql`delete from "user"`)
  sent = []
  answer = () => Response.json({ id: 'stub' })
  vi.stubEnv('BETTER_AUTH_URL', origin)
  vi.stubEnv('RESEND_API_KEY', 're_test_key')
  vi.stubEnv('MAIL_FROM', 'Made In <hello@example.com>')
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe('https://api.resend.com/emails')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer re_test_key')
    sent.push(JSON.parse(init.body as string) as Sent)
    return answer()
  })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

afterAll(async () => {
  await db().$client.end()
})

const post = (path: string, body: object) =>
  auth().handler(
    new Request(`${origin}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify(body),
    }),
  )

const askForMagicLink = () => post('/sign-in/magic-link', { email, callbackURL: '/' })
const signUp = () => post('/sign-up/email', { name: '', email, password, callbackURL: '/' })

const linkIn = (message: Sent) => new URL(message.text.match(/https?:\/\/\S+/)![0])
const open = (url: URL) => auth().handler(new Request(url))

describe('auth email with a Resend key', () => {
  it('sends the magic link to the address, and the link signs in', async () => {
    expect((await askForMagicLink()).status).toBe(200)

    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      from: 'Made In <hello@example.com>',
      to: email,
      subject: 'Your sign-in link',
    })
    const link = linkIn(sent[0]!)
    expect(link.pathname).toBe('/api/auth/magic-link/verify')
    expect((await open(link)).headers.getSetCookie().join()).toContain('session_token')
  })

  it('sends the verification link to the address, and the link signs in', async () => {
    expect((await signUp()).status).toBe(200)

    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: email, subject: 'Confirm your email' })
    const link = linkIn(sent[0]!)
    expect(link.pathname).toBe('/api/auth/verify-email')
    expect((await open(link)).headers.getSetCookie().join()).toContain('session_token')
  })

  it('sends the password reset link to the address', async () => {
    await signUp()
    sent = []

    const asked = await post('/request-password-reset', { email, redirectTo: '/reset-password' })

    expect(asked.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: email, subject: 'Reset your password' })
    expect(linkIn(sent[0]!).pathname).toMatch(/^\/api\/auth\/reset-password\/.+/)
  })

  it('sends "You already have an account" to an address that signs up again', async () => {
    await signUp()
    sent = []

    expect((await signUp()).status).toBe(200)

    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: email, subject: 'You already have an account' })
  })

  it('logs a Resend error and fails the magic link request', async () => {
    answer = () => new Response('the domain is not verified', { status: 403 })

    expect((await askForMagicLink()).status).toBe(500)

    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('403 the domain is not verified'),
    )
  })

  // Better Auth sends these in the background of a request that answers the same either way,
  // so a failure cannot tell a stranger who has an account.
  it('logs a Resend error on a password reset, which still answers as usual', async () => {
    await signUp()
    answer = () => new Response('rate limited', { status: 429 })

    const asked = await post('/request-password-reset', { email, redirectTo: '/reset-password' })

    expect(asked.status).toBe(200)
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('429 rate limited'))
  })
})

describe('auth email without a Resend key', () => {
  it('prints the link and sends nothing to Resend', async () => {
    vi.stubEnv('RESEND_API_KEY', '')

    expect((await askForMagicLink()).status).toBe(200)

    expect(sent).toEqual([])
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining(`${origin}/api/auth/magic-link/verify?token=`),
    )
  })
})
