// A winner's prize (PRD §3.15): saving it emails that winner once, and only that winner reads it.
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

import { adminActions } from '~/features/admin/admin.server'
import { contestPage } from '~/features/contests/contests.server'
import { createDb } from '~/shared/db/client'
import { auditLog } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { forgetMessages, messagesTo } from '~/shared/platform/mail'

import { contestFixture } from './setup/contest-fixture'

const db = createDb(databaseUrl())
const fx = contestFixture(databaseUrl())
const now = new Date('2026-04-05T12:00:00Z')
const admin = { userId: 'owner', role: 'admin', now }

let contestId: number

beforeEach(async () => {
  forgetMessages()
  contestId = await fx.contest({ firstDay: '2026-04-03', lastDay: '2026-04-07' })
  await fx.user('owner', { role: 'admin' })
  for (const id of ['ann', 'bob']) {
    await fx.user(id)
    await fx.join(contestId, id, { at: '2026-04-01T00:00:00Z' })
  }
  await fx.settle(contestId, '2026-04-03', [
    { userId: 'ann', total: 900 },
    { userId: 'bob', total: 899 },
  ])
})

afterEach(() => fx.remove())

afterAll(async () => {
  await fx.end()
  await db.$client.end()
})

const read = (userId: string | null) =>
  contestPage(db, userId ? { userId, now } : null, 'JAVA24', now)

describe('a winner prize', () => {
  it('emails the winner once', async () => {
    await adminActions.setWinnerPrize(db, admin, {
      contestId,
      userId: 'ann',
      prize: 'Code JAVA-7731',
    })

    const sent = messagesTo('ann@example.com')
    expect(sent).toHaveLength(1)
    expect(sent[0]?.text).toContain('Code JAVA-7731')
    expect(sent[0]?.text).toContain('14 days')
    expect(sent[0]?.text).toContain('You won place 1 on 3 April 2026.')
    expect(sent[0]?.text).toMatch(/https?:\/\/\S+\/challenge\/JAVA24/)
    expect(sent[0]?.text).not.toMatch(/contest/i)
    expect(messagesTo('bob@example.com')).toHaveLength(0)
  })

  it('shows the prize to that winner only', async () => {
    await adminActions.setWinnerPrize(db, admin, {
      contestId,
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
    await adminActions.setWinnerPrize(db, admin, { contestId, userId: 'ann', prize: 'A' })
    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, 'contest.prize'))
    expect(log?.target).toBe(`contest ${contestId}`)

    await fx.user('cat')
    await expect(
      adminActions.setWinnerPrize(db, admin, { contestId, userId: 'cat', prize: 'B' }),
    ).rejects.toThrow('not a winner')
    expect(messagesTo('cat@example.com')).toHaveLength(0)
  })
})
