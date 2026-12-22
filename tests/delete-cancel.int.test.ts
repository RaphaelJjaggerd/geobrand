// Deleting a player cancels their Stripe subscription first, and a cancel that fails keeps
// the account (PRD §3.6), through the admin's delete, which shares the step with the
// player's own.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { db } from '~/shared/db/client'
import { entitlements, plays, user } from '~/shared/db/schema'

const state = vi.hoisted(() => ({ fail: false, cancelled: [] as string[] }))
vi.mock('~/shared/platform/stripe', async (original) => {
  const real = await original<typeof import('~/shared/platform/stripe')>()
  return {
    ...real,
    stripeApi: () => ({
      ...real.stubStripe().stripe,
      cancelSubscription: async (id: string) => {
        if (state.fail) throw new Error('Stripe is down')
        state.cancelled.push(id)
      },
    }),
  }
})

afterAll(() => db().$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

beforeEach(async () => {
  state.fail = false
  state.cancelled = []
  // plays too: a row left by another file would be counted here
  await db().execute(sql`delete from plays`)
  await db().execute(sql`truncate audit_log, entitlements restart identity cascade`)
  await db().execute(sql`delete from "user"`)
  await db()
    .insert(user)
    .values([
      { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
      { id: 'ann', name: 'Ann', email: 'ann@example.com' },
    ])
  await db()
    .insert(entitlements)
    .values({
      userId: 'ann',
      kind: 'monthly',
      provider: 'stripe',
      providerRef: 'sub_1',
      activeUntil: new Date('2099-04-10T00:00:00Z'),
    })
})

describe('deleting a player with a subscription', () => {
  it('cancels the subscription, then deletes', async () => {
    await adminActions.deletePlayer(db(), owner, { id: 'ann' })
    expect(state.cancelled).toEqual(['sub_1'])
    expect(await db().select().from(user).where(eq(user.id, 'ann'))).toEqual([])
  })

  it('keeps the player, their Plus and their plays when the cancel throws', async () => {
    await db()
      .insert(plays)
      .values({ userId: 'ann', mode: 'practice', startedAt: new Date(), clientDate: '2026-03-10' })
    state.fail = true
    await expect(adminActions.deletePlayer(db(), owner, { id: 'ann' })).rejects.toThrow(
      'Stripe is down',
    )
    expect(await db().select().from(user).where(eq(user.id, 'ann'))).toHaveLength(1)
    expect(await db().select().from(entitlements)).toHaveLength(1)
    expect(await db().select().from(plays)).toHaveLength(1)
  })
})
