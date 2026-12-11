// Stripe's webhook (PRD §3.7): the signature is checked, then a paid checkout writes its
// payment and its entitlement. A replayed event finds both rows and writes nothing.
import { createHmac, timingSafeEqual } from 'node:crypto'

import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { z } from 'zod'

import { entitlements, payments, user } from '~/shared/db/schema'

type Db = PostgresJsDatabase<Record<string, unknown>>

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

/** When a first period ends. Renewals move it (6.3). */
function firstPeriodEnd(plan: 'monthly' | 'yearly' | 'lifetime', from: Date) {
  if (plan === 'lifetime') return null
  const end = new Date(from)
  end.setUTCMonth(end.getUTCMonth() + (plan === 'monthly' ? 1 : 12))
  return end
}

/** Handles one verified event. Events this app does not act on are accepted and ignored. */
export async function handleStripeEvent(db: Db, body: unknown) {
  const parsed = event.parse(body)
  if (parsed.type !== 'checkout.session.completed') return
  const checkout = session.parse(parsed.data.object)
  if (checkout.payment_status !== 'paid') return

  const { plan, userId } = checkout.metadata
  const at = new Date(parsed.created * 1000)
  // a subscription is one entitlement, whose ref is the subscription; a one-off is the charge
  const entitlementRef = checkout.subscription ?? checkout.payment_intent ?? checkout.id
  const paymentRef = checkout.invoice ?? checkout.payment_intent ?? checkout.id

  await db.transaction(async (tx) => {
    // a user deleted since the checkout started leaves the payment with no user
    const [found] = await tx.select({ id: user.id }).from(user).where(eq(user.id, userId))
    await tx
      .insert(payments)
      .values({
        userId: found?.id ?? null,
        provider: 'stripe',
        providerRef: paymentRef,
        amount: checkout.amount_total,
        currency: checkout.currency.toUpperCase(),
        kind: plan,
        createdAt: at,
      })
      .onConflictDoNothing()
    if (found)
      await tx
        .insert(entitlements)
        .values({
          userId,
          kind: plan,
          provider: 'stripe',
          providerRef: entitlementRef,
          activeUntil: firstPeriodEnd(plan, at),
        })
        .onConflictDoNothing()
  })
}

/** The route's work: 503 with no secret set, 400 for a bad signature or body, else 200. */
export async function stripeWebhook(db: Db, request: Request, now: Date) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) return new Response('Stripe is not set up', { status: 503 })
  const body = await request.text()
  if (!validSignature(body, request.headers.get('stripe-signature'), secret, now))
    return new Response('Bad signature', { status: 400 })
  try {
    await handleStripeEvent(db, JSON.parse(body))
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return new Response('Bad event', { status: 400 })
    throw error
  }
  return new Response('ok')
}
