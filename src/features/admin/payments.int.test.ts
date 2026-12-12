// Admin Payments and Plus by hand (PRD §3.9, OQ7): the log, a grant, a revoke.
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { hasPlus } from '~/shared/db/plus'
import { auditLog, entitlements, payments, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { adminActions } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const now = new Date('2026-03-10T12:00:00Z')
const owner = { userId: 'owner', role: 'admin', now }
const day = (n: number) => new Date(Date.UTC(2026, 2, n))

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, payments, entitlements restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db.insert(user).values([
    { id: 'owner', name: '', email: 'owner@example.com', role: 'admin' },
    { id: 'ann', name: '', email: 'ann@example.com' },
  ])
})

describe('Plus by hand', () => {
  it('a grant shows in isPlus and the audit log, and a revoke ends it', async () => {
    expect(await hasPlus(db, 'ann', now)).toBe(false)

    await adminActions.grantPlus(db, owner, { userId: 'ann', kind: 'lifetime' })

    expect(await hasPlus(db, 'ann', now)).toBe(true)
    const [grant] = await db.select().from(auditLog).where(eq(auditLog.action, 'plus.grant'))
    expect(grant).toMatchObject({
      adminId: 'owner',
      target: 'user ann',
      before: [],
      after: [{ id: 1, kind: 'lifetime', provider: 'admin', activeUntil: null }],
    })

    await adminActions.revokePlus(db, owner, { id: 1 })

    expect(await hasPlus(db, 'ann', now)).toBe(false)
    const [revoke] = await db.select().from(auditLog).where(eq(auditLog.action, 'plus.revoke'))
    expect(revoke).toMatchObject({
      target: 'user ann',
      after: [{ id: 1, provider: 'admin', activeUntil: now.toISOString() }],
    })
  })

  it('a month and a year run 30 and 365 days from now', async () => {
    await adminActions.grantPlus(db, owner, { userId: 'ann', kind: 'monthly' })
    await adminActions.grantPlus(db, owner, { userId: 'ann', kind: 'yearly' })

    const rows = await db.select().from(entitlements).orderBy(entitlements.id)

    expect(rows.map((row) => row.activeUntil?.toISOString())).toEqual([
      '2026-04-09T12:00:00.000Z',
      '2027-03-10T12:00:00.000Z',
    ])
  })

  it('refuses a player who is not there and writes no audit row', async () => {
    await expect(
      adminActions.grantPlus(db, owner, { userId: 'nobody', kind: 'lifetime' }),
    ).rejects.toThrow('No such player')
    expect(await db.select().from(auditLog)).toEqual([])
  })

  it('refuses to revoke a paid Plus, and one that is not there', async () => {
    await db.insert(entitlements).values({
      userId: 'ann',
      kind: 'monthly',
      provider: 'stripe',
      providerRef: 'sub_1',
      activeUntil: day(20),
    })

    await expect(adminActions.revokePlus(db, owner, { id: 1 })).rejects.toThrow('given by hand')
    await expect(adminActions.revokePlus(db, owner, { id: 99 })).rejects.toThrow('No such Plus')
    expect(await hasPlus(db, 'ann', now)).toBe(true)
  })

  it('refuses to revoke a Plus that has already ended, and writes no audit row', async () => {
    await db.insert(entitlements).values({
      userId: 'ann',
      kind: 'monthly',
      provider: 'admin',
      activeUntil: day(1),
    })

    await expect(adminActions.revokePlus(db, owner, { id: 1 })).rejects.toThrow('already ended')
    expect(await db.select().from(auditLog)).toEqual([])
    const [row] = await db.select().from(entitlements)
    expect(row!.activeUntil).toEqual(day(1))
  })

  it("lists a player's Plus with whether each still counts", async () => {
    await adminActions.grantPlus(db, owner, { userId: 'ann', kind: 'lifetime' })
    await adminActions.revokePlus(db, owner, { id: 1 })
    await adminActions.grantPlus(db, owner, { userId: 'ann', kind: 'monthly' })

    const plus = await adminActions.playerPlus(db, owner, { id: 'ann' })

    expect(plus.map((row) => [row.id, row.active])).toEqual([
      [2, true],
      [1, false],
    ])
  })
})

describe('the payments log', () => {
  const pay = (
    ref: string,
    provider: 'stripe' | 'paystack',
    status: 'paid' | 'refunded',
    d: number,
  ) => ({
    userId: 'ann',
    provider,
    providerRef: ref,
    amount: 299,
    currency: 'USD',
    kind: 'monthly' as const,
    status,
    createdAt: day(d),
  })

  it('lists newest first and narrows by provider and by status', async () => {
    await db
      .insert(payments)
      .values([
        pay('a', 'stripe', 'paid', 1),
        pay('b', 'paystack', 'paid', 2),
        pay('c', 'stripe', 'refunded', 3),
      ])
    const refs = async (filter: object) =>
      (await adminActions.payments(db, owner, filter)).rows.map((row) => row.providerRef)

    expect(await refs({})).toEqual(['c', 'b', 'a'])
    expect(await refs({ provider: 'stripe' })).toEqual(['c', 'a'])
    expect(await refs({ status: 'refunded' })).toEqual(['c'])
    expect(await refs({ provider: 'paystack', status: 'refunded' })).toEqual([])
  })

  it('keeps a payment whose account was deleted, with no email', async () => {
    await db.insert(payments).values(pay('a', 'stripe', 'paid', 1))
    await db.delete(user).where(eq(user.id, 'ann'))

    const { rows, total } = await adminActions.payments(db, owner, {})

    expect([total, rows[0]?.email]).toEqual([1, null])
  })
})
