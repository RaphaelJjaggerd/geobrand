// Paystack's webhook and the verify on return (PRD §3.7). Both name a successful charge and
// write it through `recordCharge`, so the two together make one payment and one entitlement.
// A refund or a dispute marks the payment and ends the Plus it bought.
import { createHmac, timingSafeEqual } from 'node:crypto'

import { and, eq, isNull } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { z } from 'zod'

import { entitlements, payments, user } from '~/shared/db/schema'
import {
  paystackApi,
  parseCharge,
  type PaystackApi,
  type PaystackCharge,
} from '~/shared/platform/paystack'
import { secret } from '~/shared/platform/secrets'

import { endNow } from './webhook.server'

type Db = PostgresJsDatabase<Record<string, unknown>>

const sameHex = (given: string, expected: Buffer) => {
  const bytes = Buffer.from(given, 'hex')
  return bytes.length === expected.length && timingSafeEqual(bytes, expected)
}

/**
 * Paystack's legacy `x-paystack-signature`: the HMAC-SHA512 of the body under the account's
 * secret key. Paystack stops sending it once that key is deleted.
 */
export function validPaystackSignature(body: string, header: string | null, secret: string) {
  return sameHex(header ?? '', createHmac('sha512', secret).update(body).digest())
}

const SIGNATURE_TOLERANCE_SECONDS = 300

/**
 * Paystack's `Paystack-Signature`: `t=<unix seconds>,v1=<key id>:<hex>` (several `v1` may
 * come), the HMAC-SHA512 of `t.body` under the `whsec_` webhook secret, refused when `t` is
 * more than 300 seconds from `now`.
 */
export function validTimedSignature(body: string, header: string, secret: string, now: Date) {
  const parts = header.split(',').map((part) => part.trim().split('='))
  const t = Number(parts.find(([key]) => key === 't')?.[1])
  if (!Number.isFinite(t) || Math.abs(now.getTime() / 1000 - t) > SIGNATURE_TOLERANCE_SECONDS)
    return false
  const expected = createHmac('sha512', secret).update(`${t}.${body}`).digest()
  return parts.some(
    ([key, value]) =>
      key === 'v1' && value !== undefined && sameHex(value.split(':').pop() ?? '', expected),
  )
}

/**
 * Writes a successful charge. A first charge makes the entitlement (a subscription's is
 * keyed by the subscription code, a lifetime purchase's by the charge) and a renewal, which
 * carries no checkout metadata, moves its `activeUntil` to the next payment date. Writing the
 * same charge again changes nothing.
 */
export async function recordCharge(
  db: Db,
  paystack: PaystackApi,
  charge: PaystackCharge,
  at: Date,
) {
  // a charge is a subscription's when it names a plan, or checkout said it was one
  const subscribed =
    charge.planCode !== null || charge.plan === 'monthly' || charge.plan === 'yearly'
  const subscription = subscribed
    ? await paystack.subscriptionOf(charge.customerId, {
        planCode: charge.planCode,
        amount: charge.amount,
      })
    : null
  // Paystack may send the charge before the subscription exists: the error makes it send again
  if (subscribed && !subscription) throw new Error('Paystack has no subscription yet')
  const entitlementRef = subscription?.code ?? charge.reference

  await db.transaction(async (tx) => {
    const find = () =>
      tx
        .select()
        .from(entitlements)
        .where(
          and(eq(entitlements.provider, 'paystack'), eq(entitlements.providerRef, entitlementRef)),
        )
    let [entitlement] = await find()
    const renewal = entitlement !== undefined

    if (!entitlement) {
      // a charge of no known subscription and no checkout is not ours to write
      if (!charge.userId || !charge.plan) return
      // a user deleted since the checkout started leaves the payment with no user
      const [found] = await tx.select({ id: user.id }).from(user).where(eq(user.id, charge.userId))
      if (found) {
        await tx
          .insert(entitlements)
          .values({
            userId: found.id,
            kind: charge.plan,
            provider: 'paystack',
            providerRef: entitlementRef,
            activeUntil: subscription?.nextPaymentDate ?? null,
          })
          .onConflictDoNothing()
        ;[entitlement] = await find()
      }
    }

    const kind = entitlement?.kind ?? charge.plan
    if (!kind) return
    const [added] = await tx
      .insert(payments)
      .values({
        userId: entitlement?.userId ?? null,
        provider: 'paystack',
        providerRef: charge.reference,
        amount: charge.amount,
        currency: charge.currency,
        kind,
        entitlementId: entitlement?.id ?? null,
        createdAt: at,
      })
      .onConflictDoNothing()
      .returning({ id: payments.id })
    // a replayed renewal adds no payment, so it moves nothing
    if (renewal && added && entitlement && subscription)
      await tx
        .update(entitlements)
        .set({ activeUntil: subscription.nextPaymentDate })
        .where(eq(entitlements.id, entitlement.id))
  })
}

const refund = z.object({
  status: z.string(),
  transaction_reference: z.string(),
  // the documented refund webhook sends the amount as a string ("10000")
  amount: z.coerce.number().int(),
})
const dispute = z.object({ transaction: z.object({ reference: z.string() }) })

/** A refund or a chargeback: the payment is marked and the Plus it bought ends. */
async function reversed(
  db: Db,
  reference: string,
  status: 'refunded' | 'disputed',
  at: Date,
  refunded?: number,
) {
  await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.provider, 'paystack'), eq(payments.providerRef, reference)))
    if (!payment) return
    // a partial refund leaves Plus on
    if (refunded !== undefined && refunded < payment.amount) return
    await tx.update(payments).set({ status }).where(eq(payments.id, payment.id))
    if (payment.entitlementId) await endNow(tx, payment.entitlementId, at)
  })
}

const ended = z.object({ subscription_code: z.string() })

/**
 * A subscription Paystack has disabled (`subscription.disable`): it is marked ended, so it no
 * longer counts as running. Plus is not touched: `activeUntil` is already the end of the period
 * paid for. `subscription.not_renew` is not this: it is cancel-at-period-end, and the player can
 * turn the subscription back on, so it is accepted and ignored. The pages show no payload for
 * these events; `subscription_code` is the field this reads, to be checked at launch (8.7).
 */
async function stoppedRenewing(db: Db, data: unknown, at: Date) {
  const { subscription_code: code } = ended.parse(data)
  await db
    .update(entitlements)
    .set({ subscriptionEndedAt: at })
    .where(
      and(
        eq(entitlements.provider, 'paystack'),
        eq(entitlements.providerRef, code),
        isNull(entitlements.subscriptionEndedAt),
      ),
    )
}

const event = z.object({ event: z.string(), data: z.unknown() })

/**
 * Handles one verified event. Events this app does not act on are accepted and ignored.
 */
export async function handlePaystackEvent(db: Db, paystack: PaystackApi, body: unknown, at: Date) {
  const { event: type, data } = event.parse(body)
  if (type === 'charge.success') {
    const charge = parseCharge(data)
    if (charge) await recordCharge(db, paystack, charge, at)
  } else if (type === 'refund.processed') {
    const paid = refund.parse(data)
    if (paid.status === 'processed')
      await reversed(db, paid.transaction_reference, 'refunded', at, paid.amount)
  } else if (type === 'subscription.disable') {
    await stoppedRenewing(db, data, at)
  } else if (type === 'charge.dispute.create') {
    await reversed(db, dispute.parse(data).transaction.reference, 'disputed', at)
  }
}

/** The route's work: 503 with no secret set, 401 for a bad signature, 400 for a bad body, else 200. */
export async function paystackWebhook(
  db: Db,
  request: Request,
  now: Date,
  paystack: PaystackApi = paystackApi(),
) {
  // an empty variable is how a host holds "unset": read each once, so '' is absent everywhere below
  const webhookSecret = secret('PAYSTACK_WEBHOOK_SECRET')
  const secretKey = secret('PAYSTACK_SECRET_KEY')
  if (!webhookSecret && !secretKey) return new Response('Paystack is not set up', { status: 503 })
  const body = await request.text()
  const timed = request.headers.get('paystack-signature')
  const legacy = request.headers.get('x-paystack-signature')
  // the webhook secret, when set, checks the timed header; otherwise the secret key checks the
  // legacy one (Paystack sends both while the account has both)
  const valid =
    webhookSecret && timed !== null
      ? validTimedSignature(body, timed, webhookSecret, now)
      : secretKey !== undefined && validPaystackSignature(body, legacy, secretKey)
  if (!valid) return new Response('Bad signature', { status: 401 })
  try {
    await handlePaystackEvent(db, paystack, JSON.parse(body), now)
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return new Response('Bad event', { status: 400 })
    throw error
  }
  return new Response('ok')
}

/** On return from checkout: confirms the charge with Paystack, whether or not the webhook came. */
export async function confirmReturn(db: Db, paystack: PaystackApi, reference: string, now: Date) {
  const charge = await paystack.verify(reference)
  if (charge) await recordCharge(db, paystack, charge, now)
  return charge !== null
}
