// Settling contest winners and disqualifying one (PRD §3.15, §3.10), at the job's function with
// a fixed clock.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { adminActions } from '~/features/admin/admin.server'
import { settleContests } from '~/features/contests/winners.server'
import { createDb } from '~/shared/db/client'
import {
  auditLog,
  categories,
  contestMembers,
  contestWinners,
  contests,
  entries,
  guesses,
  plays,
  rounds,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

const db = createDb(databaseUrl())
const clean = async () => {
  await db.execute(
    sql`truncate audit_log, contest_winners, contest_days, contest_members, contests, guesses, plays, rounds, entries, categories restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
}

// Nairobi is UTC+3: 21:30 UTC on 3 April is 00:30 on 4 April there
const afterDay3 = new Date('2026-04-03T21:30:00Z')
const beforeMidnight = new Date('2026-04-03T20:30:00Z')
const afterDay4 = new Date('2026-04-04T21:30:00Z')
const admin = (now: Date) => ({ userId: 'owner', role: 'admin', now })

let entryId: number
const roundIds: Record<string, number> = {}

beforeEach(async () => {
  await clean()
  await db.insert(contests).values({
    code: 'JAVA24',
    partnerName: 'Java House',
    prize: 'A coffee voucher',
    country: 'KE',
    city: 'Nairobi',
    firstDay: '2026-04-03',
    lastDay: '2026-04-07',
    winnersPerDay: 2,
    claimDays: 14,
    terms: 'Entry is free.',
  })
  await db.insert(user).values(
    ['owner', 'ann', 'bob', 'cat', 'dan'].map((id) => ({
      id,
      name: id,
      nickname: id,
      email: `${id}@example.com`,
      emailVerified: true,
      ...(id === 'owner' ? { role: 'admin' } : {}),
    })),
  )
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const [entry] = await db
    .insert(entries)
    .values({
      name: 'Fiat',
      initials: 'F',
      kind: 'brand',
      label: 'Cars',
      category: 'cars',
      tier: 1,
      year: 1899,
      city: 'Turin',
      lat: 45.07,
      lon: 7.68,
      country: 'Italy',
      region: 'Turin',
    })
    .returning()
  entryId = entry!.id
  for (const [i, date] of ['2026-04-03', '2026-04-04'].entries()) {
    const [round] = await db
      .insert(rounds)
      .values({ date, number: i + 1, entryIds: [entryId], source: 'auto' })
      .returning()
    roundIds[date] = round!.id
  }
  for (const id of ['ann', 'bob', 'cat', 'dan']) {
    await db
      .insert(contestMembers)
      .values({ contestId: 1, userId: id, joinedAt: new Date('2026-04-01T00:00:00Z') })
  }
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

/** A finished daily play on `date` scoring `points`, for each user in the list. */
async function played(date: string, scores: Record<string, number>) {
  for (const [userId, points] of Object.entries(scores)) {
    const started = new Date(`${date}T08:00:00Z`)
    const [play] = await db
      .insert(plays)
      .values({
        userId,
        roundId: roundIds[date]!,
        mode: 'daily',
        startedAt: started,
        finishedAt: new Date(`${date}T08:05:00Z`),
        total: points,
        clientDate: date,
      })
      .returning()
    await db.insert(guesses).values({
      playId: play!.id,
      userId,
      entryId,
      idx: 0,
      shownAt: started,
      guessedAt: started,
      points,
    })
  }
}

const winners = async () =>
  (await db.select().from(contestWinners).orderBy(contestWinners.day, contestWinners.place)).map(
    (w) => `${w.day} ${w.place} ${w.userId}`,
  )

describe('settling winners', () => {
  it('settles the top N once the contest country has passed midnight, not before', async () => {
    await played('2026-04-03', { ann: 900, bob: 800, cat: 700 })

    expect(await settleContests(db, beforeMidnight)).toBe(0)
    expect(await winners()).toEqual([])

    expect(await settleContests(db, afterDay3)).toBe(1)
    expect(await winners()).toEqual(['2026-04-03 1 ann', '2026-04-03 2 bob'])
  })

  it('skips a previous winner of the contest on a later day', async () => {
    await played('2026-04-03', { ann: 900, bob: 800, cat: 700 })
    await played('2026-04-04', { ann: 950, bob: 850, cat: 750, dan: 650 })
    await settleContests(db, afterDay4)

    expect(await winners()).toEqual([
      '2026-04-03 1 ann',
      '2026-04-03 2 bob',
      '2026-04-04 1 cat',
      '2026-04-04 2 dan',
    ])
  })

  it('settles nothing the second time, even when a later play would change the day', async () => {
    await played('2026-04-03', { ann: 900 })
    expect(await settleContests(db, afterDay3)).toBe(1)
    await played('2026-04-03', { bob: 990 })

    expect(await settleContests(db, afterDay3)).toBe(0)
    expect(await winners()).toEqual(['2026-04-03 1 ann'])
  })

  it('leaves off a disqualified player and a banned one', async () => {
    await db
      .update(contestMembers)
      .set({ disqualifiedAt: afterDay3, disqualifiedReason: 'x' })
      .where(eq(contestMembers.userId, 'ann'))
    await db.update(user).set({ banned: true }).where(eq(user.id, 'bob'))
    await played('2026-04-03', { ann: 900, bob: 800, cat: 700, dan: 600 })
    await settleContests(db, afterDay3)

    expect(await winners()).toEqual(['2026-04-03 1 cat', '2026-04-03 2 dan'])
  })
})

describe('disqualifying a settled winner', () => {
  it('passes the place to the next in line, and audits it with the reason', async () => {
    await played('2026-04-03', { ann: 900, bob: 800, cat: 700, dan: 600 })
    await settleContests(db, afterDay3)

    await adminActions.disqualifyMember(db, admin(afterDay3), {
      contestId: 1,
      userId: 'ann',
      reason: 'Played on two accounts',
    })

    expect(await winners()).toEqual(['2026-04-03 1 cat', '2026-04-03 2 bob'].sort())
    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, 'contest.disqualify'))
    expect(log?.after).toMatchObject({ reason: 'Played on two accounts' })
    expect(log?.target).toBe('contest 1')
    expect(log?.after).toMatchObject({ userId: 'ann' })
  })

  it('keeps the first reason when the player is disqualified again', async () => {
    await played('2026-04-03', { ann: 900, bob: 800, cat: 700 })
    await settleContests(db, afterDay3)
    const input = { contestId: 1, userId: 'ann', reason: 'Played on two accounts' }
    await adminActions.disqualifyMember(db, admin(afterDay3), input)

    await expect(
      adminActions.disqualifyMember(db, admin(afterDay3), { ...input, reason: 'Another reason' }),
    ).rejects.toThrow('already disqualified')
    const [member] = await db
      .select({ reason: contestMembers.disqualifiedReason })
      .from(contestMembers)
      .where(eq(contestMembers.userId, 'ann'))
    expect(member?.reason).toBe('Played on two accounts')
  })

  it('refuses a player who is not in the contest', async () => {
    await db.insert(user).values({ id: 'eve', name: 'eve', email: 'eve@example.com' })
    await expect(
      adminActions.disqualifyMember(db, admin(afterDay3), {
        contestId: 1,
        userId: 'eve',
        reason: 'x',
      }),
    ).rejects.toThrow('not in this contest')
  })

  it('shows the settled days and winners to the admin', async () => {
    await played('2026-04-03', { ann: 900, bob: 800 })
    await settleContests(db, afterDay3)

    const results = await adminActions.contestResults(db, admin(afterDay3), { contestId: 1 })
    expect(results.days.map((d) => [d.day, d.winners.map((w) => w.nickname)])).toEqual([
      ['2026-04-03', ['ann', 'bob']],
    ])
  })
})
