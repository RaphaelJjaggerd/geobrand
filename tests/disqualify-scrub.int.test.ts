// A player who deletes their own account loses the reason in their disqualify audit rows (PRD
// §3.15, §3.6), through the real disqualify action and the real delete endpoint.
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { adminActions } from '~/features/admin/admin.server'
import { db } from '~/shared/db/client'
import { auditLog, contestMembers, contests, user } from '~/shared/db/schema'

import { openMailedLink, post, sessionUserId, startApp } from './setup/auth-app'

let app: Awaited<ReturnType<typeof startApp>>

beforeAll(async () => {
  app = await startApp()
}, 60000)

afterAll(async () => {
  await db().delete(auditLog).where(eq(auditLog.adminId, 'dq-owner'))
  await db().delete(contests).where(eq(contests.code, 'DQ2'))
  await db().delete(user).where(eq(user.id, 'dq-owner'))
  await db().delete(user).where(eq(user.id, 'dq-other'))
  await app.close()
  await db().$client.end()
})

describe('deleting your own account', () => {
  it('blanks the disqualify reason of the player who deletes their own account, and only theirs', async () => {
    try {
      const request = app.browser()
      await post(request, '/api/auth/sign-in/magic-link', {
        email: 'dq-player@example.com',
        callbackURL: '/',
      })
      expect((await openMailedLink(request, 'dq-player@example.com')).status).toBe(302)
      const id = (await sessionUserId(request))!
      await db()
        .insert(user)
        .values([
          { id: 'dq-owner', name: '', email: 'dq-owner@example.com', role: 'admin' },
          { id: 'dq-other', name: '', email: 'dq-other@example.com' },
        ])
      const [made] = await db()
        .insert(contests)
        .values({
          code: 'DQ2',
          partnerName: 'Cafe',
          prize: 'Coffee',
          country: 'KE',
          city: 'Nairobi',
          firstDay: '2026-03-01',
          lastDay: '2026-03-31',
          winnersPerDay: 1,
          claimDays: 3,
          terms: 'None',
        })
        .returning({ id: contests.id })
      const contestId = made!.id
      await db()
        .insert(contestMembers)
        .values([
          { contestId, userId: id },
          { contestId, userId: 'dq-other' },
        ])
      const admin = { userId: 'dq-owner', role: 'admin', now: new Date() }
      await adminActions.disqualifyMember(db(), admin, {
        contestId,
        userId: id,
        reason: 'Ann Smith cheated',
      })
      await adminActions.disqualifyMember(db(), admin, {
        contestId,
        userId: 'dq-other',
        reason: 'Spam-2',
      })
      const rowsOf = async () =>
        (
          await db()
            .select()
            .from(auditLog)
            .where(eq(auditLog.target, `contest ${contestId}`))
        ).sort((x, y) => x.id - y.id)
      const [mineBefore, otherBefore] = await rowsOf()
      expect(JSON.stringify(mineBefore!.after)).toContain('Ann Smith cheated')

      expect((await post(request, '/api/auth/delete-user', {})).status).toBe(200)

      const [mine, other] = await rowsOf()
      expect(mine!.action).toBe('contest.disqualify')
      expect(mine!.target).toBe(mineBefore!.target)
      expect(mine!.createdAt).toEqual(mineBefore!.createdAt)
      expect(mine!.before).toEqual({ ...(mineBefore!.before as object), reason: null })
      expect(mine!.after).toEqual({ ...(mineBefore!.after as object), reason: null })
      expect(JSON.stringify(mine)).not.toContain('Ann Smith')
      expect(other).toEqual(otherBefore)
      expect((other!.after as { reason: string }).reason).toBe('Spam-2')
    } finally {
      await db().delete(auditLog).where(eq(auditLog.adminId, 'dq-owner'))
      await db().delete(contests).where(eq(contests.code, 'DQ2'))
    }
  }, 60000)
})
