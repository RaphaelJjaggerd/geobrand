// The contest page and joining it (PRD §3.15): who may join, and that joining twice changes nothing.
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import { contestPage, joinContest, runningContests } from '~/features/contests/contests.server'
import { createDb } from '~/shared/db/client'
import { contestMembers } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { contestFixture } from './setup/contest-fixture'

const db = createDb(databaseUrl())
const fx = contestFixture(databaseUrl())
const now = new Date('2026-04-03T12:00:00Z')

let contestId: number

beforeEach(async () => {
  contestId = await fx.contest({ firstDay: '2026-04-01', lastDay: '2026-04-07' })
  await fx.user('ann')
  await fx.user('unverified', { verified: false })
  await fx.user('guest', { guest: true })
  await fx.user('banned', { banned: true })
  await fx.user('expired', { banned: true, banExpires: new Date('2026-04-02T00:00:00Z') })
})

afterEach(() => fx.remove())

afterAll(async () => {
  await fx.end()
  await db.$client.end()
})

const join = (userId: string, country: string | null = 'KE', at = now, code = 'JAVA24') =>
  joinContest(db, { userId, now: at }, code, country)
const members = () =>
  db.select().from(contestMembers).where(eq(contestMembers.contestId, contestId))

describe('joining a contest', () => {
  it('makes a member, and a second join changes nothing', async () => {
    await join('ann')
    const [first] = await members()
    await join('ann')

    expect(await members()).toEqual([first])
  })

  it('takes the code in any case', async () => {
    await join('ann', 'KE', now, ' java24 ')

    expect(await members()).toHaveLength(1)
  })

  it('takes a player whose ban has run out', async () => {
    await join('expired')

    expect(await members()).toHaveLength(1)
  })

  it.each([
    ['a guest', 'guest', 'KE', 'needs an account'],
    ['an unverified email', 'unverified', 'KE', 'Verify your email'],
    ['a banned account', 'banned', 'KE', 'cannot join'],
    ['another country', 'ann', 'UG', 'open to players in Kenya'],
    ['no country', 'ann', null, 'open to players in Kenya'],
  ])('refuses %s with a reason', async (_name, userId, country, reason) => {
    await expect(join(userId, country)).rejects.toThrow(reason)
    expect(await members()).toEqual([])
  })

  it('refuses a contest that has ended', async () => {
    await expect(join('ann', 'KE', new Date('2026-04-09T00:00:00Z'))).rejects.toThrow('has ended')
    expect(await members()).toEqual([])
  })

  it('takes a join on the last day', async () => {
    await join('ann', 'KE', new Date('2026-04-07T20:00:00Z'))

    expect(await members()).toHaveLength(1)
  })

  it('refuses a code with no contest', async () => {
    await expect(join('ann', 'KE', now, 'NOPE')).rejects.toThrow('no challenge')
  })
})

describe('the running contests', () => {
  it('lists a contest until its last day has ended, and not after', async () => {
    expect((await runningContests(db, now)).map((c) => c.code)).toEqual(['JAVA24'])
    expect(await runningContests(db, new Date('2026-04-09T00:00:00Z'))).toEqual([])
  })

  it('names the partner, prize, place and last day', async () => {
    expect(await runningContests(db, now)).toEqual([
      {
        code: 'JAVA24',
        partnerName: 'Java House',
        prize: 'A coffee voucher',
        city: 'Nairobi',
        countryName: 'Kenya',
        lastDay: '2026-04-07',
      },
    ])
  })
})

describe('the contest page', () => {
  it('reads without a session and shows nobody as a member', async () => {
    const page = await contestPage(db, null, 'java24', now)

    expect(page).toMatchObject({
      code: 'JAVA24',
      partnerName: 'Java House',
      countryName: 'Kenya',
      ended: false,
      member: false,
      hasLogo: false,
    })
  })

  it('shows a member as one, and is null for a code with no contest', async () => {
    await join('ann')

    expect((await contestPage(db, { userId: 'ann', now }, 'JAVA24', now))?.member).toBe(true)
    expect((await contestPage(db, { userId: 'ann', now }, 'NOPE', now)) === null).toBe(true)
  })

  it('reads an ended contest as ended', async () => {
    const page = await contestPage(db, null, 'JAVA24', new Date('2026-04-09T00:00:00Z'))

    expect(page?.ended).toBe(true)
  })
})
