// The Payments log and Plus by hand (PRD §3.9, OQ7): read the `payments` table, and give or
// take back a Plus that has no payment behind it (the `admin` provider).
import { and, count, desc, eq } from 'drizzle-orm'

import { isPlus } from '~/core/plus'
import { entitlements, payments, user } from '~/shared/db/schema'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'
import {
  PAYMENTS_PAGE_SIZE,
  paymentsFilter,
  type PaymentsFilter,
  type PlusGrant,
  type PlusRevoke,
} from './inputs'

const DAY = 86_400_000
/** How long a granted Plus runs; a lifetime has no end. */
const GRANT_DAYS = { monthly: 30, yearly: 365 } as const

/** What the audit log keeps of a user's Plus: no email, so deleting an account leaves none. */
const plusState = async (tx: Db, userId: string) => {
  const rows = await tx
    .select({
      id: entitlements.id,
      kind: entitlements.kind,
      provider: entitlements.provider,
      activeUntil: entitlements.activeUntil,
    })
    .from(entitlements)
    .where(eq(entitlements.userId, userId))
    .orderBy(entitlements.id)
  return rows.map((row) => ({ ...row, activeUntil: row.activeUntil?.toISOString() ?? null }))
}

async function mustBeUser(db: Db, id: string) {
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.id, id))
  if (!row) throw new Error('No such player')
}

export const paymentActions = {
  /** One page of the payments log, newest first, narrowed by provider and status. */
  async payments(db: Db, caller: AdminCaller, input: PaymentsFilter = {}) {
    requireAdmin(caller)
    const { provider, status, page } = paymentsFilter.parse(input)
    const filter = and(
      provider ? eq(payments.provider, provider) : undefined,
      status ? eq(payments.status, status) : undefined,
    )
    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(payments)
      .where(filter)
    const rows = await db
      .select({
        id: payments.id,
        createdAt: payments.createdAt,
        email: user.email,
        provider: payments.provider,
        providerRef: payments.providerRef,
        amount: payments.amount,
        currency: payments.currency,
        kind: payments.kind,
        status: payments.status,
      })
      .from(payments)
      .leftJoin(user, eq(user.id, payments.userId))
      .where(filter)
      .orderBy(desc(payments.createdAt), desc(payments.id))
      .limit(PAYMENTS_PAGE_SIZE)
      .offset((page - 1) * PAYMENTS_PAGE_SIZE)
    return {
      rows: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      total,
      page,
      pageSize: PAYMENTS_PAGE_SIZE,
    }
  },

  /** A player's Plus rows, newest first, and whether each still gives Plus. */
  async playerPlus(db: Db, caller: AdminCaller, input: { id: string }) {
    requireAdmin(caller)
    const rows = await db
      .select({
        id: entitlements.id,
        kind: entitlements.kind,
        provider: entitlements.provider,
        activeUntil: entitlements.activeUntil,
        createdAt: entitlements.createdAt,
      })
      .from(entitlements)
      .where(eq(entitlements.userId, input.id))
      .orderBy(desc(entitlements.createdAt), desc(entitlements.id))
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      provider: row.provider,
      activeUntil: row.activeUntil?.toISOString() ?? null,
      active: isPlus([row], caller.now),
      createdAt: row.createdAt.toISOString(),
    }))
  },

  /** Gives a player Plus with no payment behind it: a gift, or a refund made good. */
  async grantPlus(db: Db, caller: AdminCaller, input: PlusGrant) {
    requireAdmin(caller)
    const { userId, kind } = input
    await mustBeUser(db, userId)
    await audited(db, caller, {
      action: 'plus.grant',
      target: `user ${userId}`,
      read: (tx) => plusState(tx, userId),
      write: (tx) =>
        tx.insert(entitlements).values({
          userId,
          kind,
          provider: 'admin',
          activeUntil:
            kind === 'lifetime' ? null : new Date(caller.now.getTime() + GRANT_DAYS[kind] * DAY),
        }),
    })
  },

  /**
   * Ends a Plus that was given by hand, now. A paid one is refused: its payment is
   * refunded in the provider's dashboard, and the webhook ends it (OQ10).
   */
  async revokePlus(db: Db, caller: AdminCaller, input: PlusRevoke) {
    requireAdmin(caller)
    const { id } = input
    const [row] = await db
      .select({ userId: entitlements.userId, provider: entitlements.provider })
      .from(entitlements)
      .where(eq(entitlements.id, id))
    if (!row) throw new Error('No such Plus')
    if (row.provider !== 'admin') throw new Error('Only a Plus given by hand can be revoked here')
    await audited(db, caller, {
      action: 'plus.revoke',
      target: `user ${row.userId}`,
      read: (tx) => plusState(tx, row.userId),
      write: (tx) =>
        tx.update(entitlements).set({ activeUntil: caller.now }).where(eq(entitlements.id, id)),
    })
  },
}
