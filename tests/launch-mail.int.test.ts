// The launch email (PRD §3.15, card 10C.4): going live puts the waitlist in a queue, and a job
// sends it at most 70 a day, each account once.
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { adminActions } from '~/features/admin/admin.server'
import { sendLaunchMails } from '~/features/admin/launch-mail.server'
import { createDb } from '~/shared/db/client'
import { launchMails, settings, user } from '~/shared/db/schema'
import { clearSettingsCache } from '~/shared/db/settings'
import { databaseUrl } from '~/shared/db/url'
import { forgetMessages, messagesTo } from '~/shared/platform/mail'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const now = new Date('2026-12-31T21:00:00Z')
const owner = { userId: 'owner', role: 'admin', now }
const HOUR = 60 * 60 * 1000
const later = (hours: number) => new Date(now.getTime() + hours * HOUR)

const email = (i: number) => `p${i}@example.com`
/** Accounts p0, p1, ... who signed up in that order, a second apart. */
const accounts = (n: number, extra: Partial<typeof user.$inferInsert> = {}, from = 0) =>
  db.insert(user).values(
    Array.from({ length: n }, (_, k) => ({
      id: `p${from + k}`,
      name: 'P',
      email: email(from + k),
      emailVerified: true,
      createdAt: new Date(Date.UTC(2026, 11, 1) + (from + k) * 1000),
      ...extra,
    })),
  )
/** How many launch emails each of p0..p(n-1) has had. */
const had = (n: number) => Array.from({ length: n }, (_, i) => messagesTo(email(i)).length)
const goLive = () => adminActions.goLiveNow(db, owner)
const send = (at: Date) => sendLaunchMails(db, at, 0)
const toPreview = async () => {
  await db.update(settings).set({ json: { round1Date: '2026-12-01', preview: true } })
  clearSettingsCache()
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.env.ADMIN_EMAILS = 'owner@example.com'
  forgetMessages()
  await db.execute(sql`truncate audit_log, settings, rounds restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values({
    id: 'owner',
    name: 'Owner',
    email: 'owner@example.com',
    emailVerified: true,
    role: 'admin',
  })
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-12-01' } })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('the launch email', () => {
  it('goes to 150 accounts as 70, then 70, then 10, in list order, nobody twice', async () => {
    await accounts(150)
    await goLive()
    const reached = () => had(150).filter((n) => n > 0).length

    expect(await send(now)).toBe(70)
    expect(had(150)).toEqual([...Array(70).fill(1), ...Array(80).fill(0)])
    expect(await send(later(23))).toBe(0)
    expect(await send(later(24))).toBe(70)
    expect(reached()).toBe(140)
    expect(await send(later(48))).toBe(10)
    expect(await send(later(72))).toBe(0)
    expect(had(150)).toEqual(Array(150).fill(1))
  })

  it('says the game is live, gives the link, and why it came', async () => {
    await accounts(1)
    await goLive()
    await send(now)

    const [message] = messagesTo(email(0))
    expect(message!.subject).toBe('GeoBrand is live')
    expect(message!.text).toContain("today's round is ready")
    expect(message!.text).toContain('http://localhost:3000')
    expect(message!.text).toContain('once because you joined the waitlist')
  })

  it('skips the unverified, the banned, guests, admins and later sign-ups', async () => {
    await accounts(1)
    await accounts(1, { emailVerified: false }, 1)
    await accounts(1, { banned: true }, 2)
    await accounts(1, { isAnonymous: true }, 3)
    await goLive()
    await accounts(1, {}, 4)

    expect(await send(now)).toBe(1)
    expect(had(5)).toEqual([1, 0, 0, 0, 0])
    // the owner has the go-live notice only
    expect(messagesTo('owner@example.com')).toHaveLength(1)
  })

  it('skips an account banned after go-live', async () => {
    await accounts(2)
    await goLive()
    await db.execute(sql`update "user" set banned = true where id = 'p0'`)

    await send(now)
    expect(had(2)).toEqual([0, 1])
  })

  it('sends nothing before go-live', async () => {
    await accounts(2)
    expect(await send(now)).toBe(0)
    expect(had(2)).toEqual([0, 0])
  })

  it('does not send again after a second go-live', async () => {
    await accounts(2)
    await goLive()
    await send(now)

    await toPreview()
    expect(await goLive()).toBe(true)
    expect(await send(later(48))).toBe(0)
    expect(had(2)).toEqual([1, 1])
  })

  it('does not send twice or pass 70 when two runs overlap', async () => {
    await accounts(100)
    await goLive()

    const [a, b] = await Promise.all([send(now), send(now)])
    expect(a! + b!).toBe(70)
    expect(had(100)).toEqual([...Array(70).fill(1), ...Array(30).fill(0)])
  })

  it('marks an account sent before its message goes, so a restart cannot repeat it', async () => {
    await accounts(1)
    await goLive()
    vi.stubEnv('RESEND_API_KEY', 're_test_key')
    let marked: unknown
    vi.stubGlobal('fetch', async () => {
      ;[marked] = await db.select({ sentAt: launchMails.sentAt }).from(launchMails)
      return new Response('{}')
    })

    await send(now)
    expect(marked).toEqual({ sentAt: now })
  })

  it('stops at a refused message, carries on with the others, and tries it again', async () => {
    await accounts(3)
    await goLive()
    vi.stubEnv('RESEND_API_KEY', 're_test_key')
    const sent: string[] = []
    let refuse = true
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { to } = JSON.parse(init.body as string) as { to: string }
      if (to === email(1) && refuse) return new Response('quota', { status: 429 })
      sent.push(to)
      return new Response('{}')
    })

    expect(await send(now)).toBe(1)
    expect(sent).toEqual([email(0)])
    expect(await send(later(0.1))).toBe(1)
    expect(sent).toEqual([email(0), email(2)])
    refuse = false
    expect(await send(later(2))).toBe(1)
    expect(sent).toEqual([email(0), email(2), email(1)])
  })

  it('gives Resend a key per account, so a retry cannot deliver twice', async () => {
    await accounts(2)
    await goLive()
    vi.stubEnv('RESEND_API_KEY', 're_test_key')
    const keys: (string | null)[] = []
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      keys.push(new Headers(init.headers).get('idempotency-key'))
      return new Response('{}')
    })

    await send(now)
    expect(keys).toEqual(['launch-p0', 'launch-p1'])
  })
})
