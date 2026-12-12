// Guest linking (PRD §3.6) against the real app: a guest signs in through each sign-in
// method's endpoints, and their plays, guesses and reports move to the account. Google and
// Facebook themselves are stubbed (tests/setup/*-token-stub.ts).
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { db } from '~/shared/db/client'
import {
  categories,
  dailyUsage,
  entries,
  guesses,
  plays,
  reports,
  roomResults,
  rooms,
  rounds,
  settings,
  user,
} from '~/shared/db/schema'

import {
  backFromProvider,
  openMailedLink,
  post,
  sessionUserId,
  signIn,
  signUp,
  startApp,
  stubProviders,
  type Browser,
} from '../../../tests/setup/auth-app'
import { facebookPerson } from '../../../tests/setup/facebook-token-stub'
import { googlePerson } from '../../../tests/setup/google-token-stub'

let app: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  process.env.GOOGLE_CLIENT_ID = 'test-client-id'
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
  process.env.FACEBOOK_CLIENT_ID = 'test-app-id'
  process.env.FACEBOOK_CLIENT_SECRET = 'test-app-secret'
  // before the server starts, so that it never reads the flag as off
  const json = { round1Date: '2026-01-01', flags: { facebook: true } }
  await db()
    .insert(settings)
    .values({ id: 1, json })
    .onConflictDoUpdate({ target: settings.id, set: { json } })
  app = await startApp([stubProviders])
}, 60000)

afterAll(async () => {
  await app.close()
  await db().delete(settings)
  await db().$client.end()
})

beforeEach(async () => {
  await db().execute(sql`delete from rooms`)
  await db().execute(sql`delete from guesses`)
  await db().execute(sql`delete from plays`)
  await db().execute(sql`delete from reports`)
  await db().execute(sql`delete from rounds`)
  await db().execute(sql`delete from entries`)
  await db().execute(sql`delete from categories`)
  await db().execute(sql`delete from "user"`)
})

const browser = () => app.browser()

const signedInId = async (request: Browser) => (await sessionUserId(request))!

async function becomeGuest(request: Browser) {
  expect((await post(request, '/api/auth/sign-in/anonymous', {})).status).toBe(200)
  return signedInId(request)
}

/** Asks for a link, reads it from the test mail route, opens it, and returns the account's id. */
async function signInWithLink(request: Browser, email: string) {
  const asked = await post(request, '/api/auth/sign-in/magic-link', { email, callbackURL: '/' })
  expect(asked.status).toBe(200)
  expect((await openMailedLink(request, email)).status).toBe(302)
  return signedInId(request)
}

/** Signs in through Google or Facebook and returns the account's id. */
async function signInThrough(request: Browser, provider: 'google' | 'facebook', email: string) {
  const back = await backFromProvider(request, provider, email)
  // a refused sign-in redirects too, to an error page
  expect(back.headers.get('location')).toBe('/')
  return signedInId(request)
}

const signInWithGoogle = (request: Browser, email: string) =>
  signInThrough(request, 'google', email)

const signInWithFacebook = (request: Browser, email: string) =>
  signInThrough(request, 'facebook', email)

/**
 * A new address signs up and opens the verification link in the same browser; an address
 * with an account signs in with its password. Returns the account's id.
 */
async function signInWithPassword(request: Browser, email: string) {
  const password = 'first password'
  const existing = await db().select({ id: user.id }).from(user).where(eq(user.email, email))
  if (existing.length) {
    expect((await signIn(request, email, password)).status).toBe(200)
  } else {
    expect((await signUp(request, email, password)).status).toBe(200)
    expect((await openMailedLink(request, email)).status).toBe(302)
  }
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
  { method: 'magic link', signInBy: signInWithLink, nickname: 'player' },
  { method: 'email and password', signInBy: signInWithPassword, nickname: 'player' },
  { method: 'Google', signInBy: signInWithGoogle, nickname: googlePerson.name },
  { method: 'Facebook', signInBy: signInWithFacebook, nickname: facebookPerson.name },
])('guest linking by $method', ({ signInBy, nickname }) => {
  it("moves a guest's daily play, its guesses and a report to the new account", async () => {
    const { entryIds, roundIds } = await seed()
    const request = browser()
    const guest = await becomeGuest(request)
    await playDaily(guest, roundIds[0], entryIds[0], 100)
    await report(guest, entryIds[0], 'from the guest')

    const account = await signInBy(request, 'player@example.com')

    expect(account).not.toBe(guest)
    expect(await playRows()).toEqual([{ userId: account, roundId: roundIds[0], total: 100 }])
    expect(await guessRows()).toEqual([{ userId: account, points: 100 }])
    expect(await reportRows()).toEqual([
      { userId: account, entryId: entryIds[0], note: 'from the guest' },
    ])
    expect(await accounts()).toEqual([{ id: account, nickname }])
  }, 60000)

  it("moves a guest's room result and holds their seat as the account", async () => {
    const request = browser()
    const guest = await becomeGuest(request)
    const [room] = await db()
      .insert(rooms)
      .values({
        code: 'LIME-42',
        mode: 'brands',
        size: 4,
        roundSpec: { kind: 'normal' },
        players: ['someone', guest],
      })
      .returning({ id: rooms.id })
    await db()
      .insert(roomResults)
      .values({ roomId: room!.id, userId: guest, nickname: 'Gus', total: 3000, place: 2 })

    const account = await signInBy(request, 'player@example.com')

    expect(account).not.toBe(guest)
    expect(await db().select({ userId: roomResults.userId }).from(roomResults)).toEqual([
      { userId: account },
    ])
    expect((await db().select({ players: rooms.players }).from(rooms))[0]?.players).toEqual([
      'someone',
      account,
    ])
  }, 60000)

  it('drops the guest seat, keeping the order, when the account already holds a seat in the room', async () => {
    const account = await signInBy(browser(), 'player@example.com')
    const request = browser()
    const guest = await becomeGuest(request)
    await db()
      .insert(rooms)
      .values({
        code: 'LIME-43',
        mode: 'brands',
        size: 4,
        roundSpec: { kind: 'normal' },
        players: [guest, 'someone', account],
      })

    expect(await signInBy(request, 'player@example.com')).toBe(account)

    expect((await db().select({ players: rooms.players }).from(rooms))[0]?.players).toEqual([
      account,
      'someone',
    ])
  }, 60000)

  it("keeps the account's row where both have the same round or report, and moves the rest", async () => {
    const { entryIds, roundIds } = await seed()
    const earlier = browser()
    const account = await signInBy(earlier, 'player@example.com')
    await playDaily(account, roundIds[0], entryIds[0], 200)
    await report(account, entryIds[0], 'from the account')

    const request = browser()
    const guest = await becomeGuest(request)
    await playDaily(guest, roundIds[0], entryIds[0], 100)
    await playDaily(guest, roundIds[1], entryIds[1], 300)
    await report(guest, entryIds[0], 'from the guest')
    await report(guest, entryIds[1], 'only the guest')

    expect(await signInBy(request, 'player@example.com')).toBe(account)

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

describe('guest linking and daily usage', () => {
  it("adds the guest's usage to the account's on the same day, and moves other days", async () => {
    const earlier = browser()
    const account = await signInWithLink(earlier, 'player@example.com')
    await db().insert(dailyUsage).values({ userId: account, date: '2026-03-10', practiceRounds: 2 })

    const request = browser()
    const guest = await becomeGuest(request)
    await db()
      .insert(dailyUsage)
      .values([
        { userId: guest, date: '2026-03-10', practiceRounds: 1, adHints: 1 },
        { userId: guest, date: '2026-03-11', practiceRounds: 3 },
      ])

    expect(await signInWithLink(request, 'player@example.com')).toBe(account)

    expect(await db().select().from(dailyUsage).orderBy(dailyUsage.date)).toEqual([
      { userId: account, date: '2026-03-10', practiceRounds: 3, adHints: 1 },
      { userId: account, date: '2026-03-11', practiceRounds: 3, adHints: 0 },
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

    const back = await backFromProvider(request, 'google', 'unverified:player@example.com')

    expect(back.headers.get('location')).toContain('error=account_not_linked')
    expect(await (await request('/api/auth/get-session')).json()).toBeNull()
  }, 60000)
})
