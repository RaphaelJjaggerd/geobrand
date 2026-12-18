// A winner's prize (PRD §3.15): saving it emails that winner once, and only that winner reads it.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { adminActions } from '~/features/admin/admin.server'
import { contestPage } from '~/features/contests/contests.server'
import { createDb } from '~/shared/db/client'
import {
  auditLog,
  contestDays,
  contestMembers,
  contestWinners,
  contests,
  user,
} from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { forgetMessages, messagesTo } from '~/shared/platform/mail'

const db = createDb(databaseUrl())
const now = new Date('2026-04-05T12:00:00Z')
const admin = { userId: 'owner', role: 'admin', now }

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, contest_winners, contest_days, contest_members, contests restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  forgetMessages()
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
    ['owner', 'ann', 'bob'].map((id) => ({
      id,
      name: id,
      nickname: id,
      email: `${id}@example.com`,
      emailVerified: true,
      ...(id === 'owner' ? { role: 'admin' } : {}),
    })),
  )
  await db.insert(contestDays).values({ contestId: 1, day: '2026-04-03' })
  for (const [i, userId] of ['ann', 'bob'].entries()) {
    await db
      .insert(contestMembers)
      .values({ contestId: 1, userId, joinedAt: new Date('2026-04-01T00:00:00Z') })
    await db
      .insert(contestWinners)
      .values({ contestId: 1, day: '2026-04-03', place: i + 1, userId, total: 900 - i })
  }
})

afterAll(async () => {
  await db.execute(
    sql`truncate audit_log, contest_winners, contest_days, contest_members, contests restart identity cascade`,
  )
  await db.execute(sql`delete from "user"`)
  await db.$client.end()
})

const read = (userId: string | null) =>
  contestPage(db, userId ? { userId, now } : null, 'JAVA24', now)

describe('a winner prize', () => {
  it('emails the winner once', async () => {
    await adminActions.setWinnerPrize(db, admin, {
      contestId: 1,
      userId: 'ann',
      prize: 'Code JAVA-7731',
    })

    const sent = messagesTo('ann@example.com')
    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toContain('Code JAVA-7731')
    expect(sent[0]?.text).toContain('14 days')
    expect(sent[0]?.text).toMatch(/https?:\/\/\S+\/contest\/JAVA24/)
    expect(messagesTo('bob@example.com')).toHaveLength(0)
  })

  it('shows the prize to that winner only', async () => {
    await adminActions.setWinnerPrize(db, admin, {
      contestId: 1,
      userId: 'ann',
      prize: 'Code JAVA-7731',
    })
    expect((await read('ann'))?.myPrize).toMatchObject({ prize: 'Code JAVA-7731', place: 1 })
    expect((await read('bob'))?.myPrize).toBeNull()
    expect((await read(null))?.myPrize).toBeNull()
    expect(JSON.stringify(await read('bob'))).not.toContain('JAVA-7731')
    expect(JSON.stringify(await read(null))).not.toContain('JAVA-7731')
  })

  it('audits the save, and refuses a player who has not won', async () => {
    await adminActions.setWinnerPrize(db, admin, { contestId: 1, userId: 'ann', prize: 'A' })
    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, 'contest.prize'))
    expect(log?.target).toBe('contest 1')

    await db.insert(user).values({
      id: 'cat',
      name: 'cat',
      email: 'cat@example.com',
      emailVerified: true,
    })
    await expect(
      adminActions.setWinnerPrize(db, admin, { contestId: 1, userId: 'cat', prize: 'B' }),
    ).rejects.toThrow('not a winner')
    expect(messagesTo('cat@example.com')).toHaveLength(0)
  })
})
