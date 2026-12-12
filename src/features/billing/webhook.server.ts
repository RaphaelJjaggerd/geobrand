// Stripe's webhook (PRD §3.7): the signature is checked, then a paid checkout writes its
// payment and entitlement, a renewal moves `activeUntil`, and a refund, a chargeback or an
// ended subscription ends Plus. A replayed event writes nothing twice.
import { createHmac, timingSafeEqual } from 'node:crypto'

import { and, eq, gt, inArray, isNull, or } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { z } from 'zod'

import { withGrace } from '~/core/plus'
import { entitlements, payments, user } from '~/shared/db/schema'
import { stripeApi, type StripeApi } from '~/shared/platform/stripe'
import { secret } from '~/shared/platform/secrets'

type Db = PostgresJsDatabase<Record<string, unknown>>
type Tx = Pick<Db, 'select' | 'insert' | 'update'>

const TOLERANCE_SECONDS = 300

/** Whether `header` (Stripe's `t=…,v1=…`) signs `body` with `secret`, within five minutes of `now`. */
export function validSignature(body: string, header: string | null, secret: string, now: Date) {
  const parts = (header ?? '').split(',').map((part) => part.split('=') as [string, string])
  const time = parts.find(([key]) => key === 't')?.[1]
  if (!time || Math.abs(now.getTime() / 1000 - Number(time)) > TOLERANCE_SECONDS) return false
  const expected = createHmac('sha256', secret).update(`${time}.${body}`).digest()
  return parts
    .filter(([key]) => key === 'v1')
    .some(([, value]) => {
      const given = Buffer.from(value ?? '', 'hex')
      return given.length === expected.length && timingSafeEqual(given, expected)
    })
}

const event = z.object({
  id: z.string(),
  type: z.string(),
  created: z.number(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
})

const session = z.object({
  id: z.string(),
  payment_status: z.string(),
  amount_total: z.number().int(),
  currency: z.string(),
  subscription: z.string().nullish(),
  invoice: z.string().nullish(),
  payment_intent: z.string().nullish(),
  metadata: z.object({
    userId: z.string(),
    plan: z.enum(['monthly', 'yearly', 'lifetime']),
  }),
})

/** When a first period ends, with the grace. A renewal moves it to the period its invoice covers. */
function firstPeriodEnd(plan: 'monthly' | 'yearly' | 'lifetime', from: Date) {
  if (plan === 'lifetime') return null
  const end = new Date(from)
  end.setUTCMonth(end.getUTCMonth() + (plan === 'monthly' ? 1 : 12))
  return withGrace(end)
}

const invoice = z.object({
  id: z.string(),
  subscription: z.string().nullish(),
  billing_reason: z.string().nullish(),
  amount_paid: z.number().int(),
  currency: z.string(),
  lines: z.object({ data: z.array(z.object({ period: z.object({ end: z.number() }) })).min(1) }),
})

// A refunded charge and a dispute name the money by its invoice (a subscription's) or its
// payment intent (a one-off), which is what `payments.providerRef` holds.
const money = z.object({
  invoice: z.string().nullish(),
  payment_intent: z.string().nullish(),
  refunded: z.boolean().optional(),
})

const subscription = z.object({ id: z.string() })

async function completed(db: Tx, checkoutObject: unknown, at: Date) {
  const checkout = session.parse(checkoutObject)
  if (checkout.payment_status !== 'paid') return
  const { plan, userId } = checkout.metadata
  // a subscription is one entitlement, whose ref is the subscription; a one-off is the charge
  const entitlementRef = checkout.subscription ?? checkout.payment_intent ?? checkout.id
  const paymentRef = checkout.invoice ?? checkout.payment_intent ?? checkout.id

  // a user deleted since the checkout started leaves the payment with no user
  const [found] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId))
  if (found)
    await db
      .insert(entitlements)
      .values({
        userId,
        kind: plan,
        provider: 'stripe',
        providerRef: entitlementRef,
        activeUntil: firstPeriodEnd(plan, at),
      })
      .onConflictDoNothing()
  const [entitlement] = await db
    .select({ id: entitlements.id })
    .from(entitlements)
    .where(and(eq(entitlements.provider, 'stripe'), eq(entitlements.providerRef, entitlementRef)))
  await db
    .insert(payments)
    .values({
      userId: found?.id ?? null,
      provider: 'stripe',
      providerRef: paymentRef,
      amount: checkout.amount_total,
      currency: checkout.currency.toUpperCase(),
      kind: plan,
      entitlementId: entitlement?.id ?? null,
      createdAt: at,
    })
    .onConflictDoNothing()
}

/** A subscription's next charge: one payment, and the same entitlement runs on. */
async function renewed(db: Tx, invoiceObject: unknown, at: Date) {
  const paid = invoice.parse(invoiceObject)
  // the first invoice is the checkout's, which wrote it
  if (paid.billing_reason !== 'subscription_cycle' || !paid.subscription) return
  const [entitlement] = await db
    .select()
    .from(entitlements)
    .where(
      and(eq(entitlements.provider, 'stripe'), eq(entitlements.providerRef, paid.subscription)),
    )
  if (!entitlement) return
  const [added] = await db
    .insert(payments)
    .values({
      userId: entitlement.userId,
      provider: 'stripe',
      providerRef: paid.id,
      amount: paid.amount_paid,
      currency: paid.currency.toUpperCase(),
      kind: entitlement.kind,
      entitlementId: entitlement.id,
      createdAt: at,
    })
    .onConflictDoNothing()
    .returning({ id: payments.id })
  // a replayed invoice adds no payment, so it moves nothing
  if (added)
    await db
      .update(entitlements)
      .set({
        activeUntil: withGrace(
          new Date(Math.max(...paid.lines.data.map((l) => l.period.end)) * 1000),
        ),
      })
      .where(eq(entitlements.id, entitlement.id))
}

/** Ends an entitlement now, or leaves it if it ends sooner. */
export const endNow = (db: Tx, id: number, at: Date) =>
  db
    .update(entitlements)
    .set({ activeUntil: at })
    .where(
      and(
        eq(entitlements.id, id),
        or(isNull(entitlements.activeUntil), gt(entitlements.activeUntil, at)),
      ),
    )

/** A refund or a chargeback: the payment is marked and the Plus it bought ends. */
async function reversed(
  db: Tx,
  stripe: StripeApi,
  object: unknown,
  status: 'refunded' | 'disputed',
  at: Date,
) {
  const named = money.parse(object)
  // a partial refund leaves Plus on
  if (status === 'refunded' && named.refunded !== true) return
  // a dispute carries no invoice, only the payment intent, and a subscription's payment is
  // keyed by its invoice: ask Stripe which invoice that intent paid
  const invoiceRef =
    named.invoice ?? (named.payment_intent ? await stripe.invoiceOf(named.payment_intent) : null)
  const refs = [invoiceRef, named.payment_intent].filter((ref): ref is string => !!ref)
  if (!refs.length) return
  const rows = await db
    .update(payments)
    .set({ status })
    .where(and(eq(payments.provider, 'stripe'), inArray(payments.providerRef, refs)))
    .returning({ entitlementId: payments.entitlementId })
  for (const { entitlementId } of rows) if (entitlementId) await endNow(db, entitlementId, at)
}

/** A cancelled subscription whose period has run out: Plus ends where it ends. */
async function expired(db: Tx, object: unknown, at: Date) {
  const { id } = subscription.parse(object)
  const [entitlement] = await db
    .select({ id: entitlements.id })
    .from(entitlements)
    .where(and(eq(entitlements.provider, 'stripe'), eq(entitlements.providerRef, id)))
  if (!entitlement) return
  // the one place a subscription is marked ended; a refund or chargeback does not
  await db
    .update(entitlements)
    .set({ subscriptionEndedAt: at })
    .where(eq(entitlements.id, entitlement.id))
  await endNow(db, entitlement.id, at)
}

/**
 * Handles one verified event. Events this app does not act on are accepted and ignored,
 * among them `customer.subscription.updated`: a cancel there keeps Plus to the period end,
 * which `activeUntil` already is.
 */
export async function handleStripeEvent(db: Db, stripe: StripeApi, body: unknown) {
  const { type, created, data } = event.parse(body)
  const at = new Date(created * 1000)
  const object = data.object
  await db.transaction(async (tx) => {
    if (type === 'checkout.session.completed') await completed(tx, object, at)
    else if (type === 'invoice.paid') await renewed(tx, object, at)
    else if (type === 'charge.refunded') await reversed(tx, stripe, object, 'refunded', at)
    else if (type === 'charge.dispute.created') await reversed(tx, stripe, object, 'disputed', at)
    else if (type === 'customer.subscription.deleted') await expired(tx, object, at)
  })
}

/** The route's work: 503 with no secret set, 400 for a bad signature or body, else 200. */
export async function stripeWebhook(
  db: Db,
  request: Request,
  now: Date,
  stripe: StripeApi = stripeApi(),
) {
  const webhookSecret = secret('STRIPE_WEBHOOK_SECRET')
  if (!webhookSecret) return new Response('Stripe is not set up', { status: 503 })
  const body = await request.text()
  if (!validSignature(body, request.headers.get('stripe-signature'), webhookSecret, now))
    return new Response('Bad signature', { status: 400 })
  try {
    await handleStripeEvent(db, stripe, JSON.parse(body))
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return new Response('Bad event', { status: 400 })
    throw error
  }
  return new Response('ok')
}
