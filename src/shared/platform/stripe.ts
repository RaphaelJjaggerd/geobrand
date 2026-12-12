// Stripe behind an interface (PRD §3.7), shared because deleting an account cancels its
// subscription (§3.6). With STRIPE_SECRET_KEY set it calls Stripe's REST
// API; without it, a stub that keeps what it was asked and sends the player to a local page,
// so nothing here needs a real key until the launch checklist (8.7).

import { secret } from './secrets'

/** Stripe's id for the one product every Plus plan hangs off. */
export const PRODUCT_ID = 'geobrand-plus'

/**
 * The one API version this app is written against, sent on every call. The webhook reads
 * `invoice.subscription` and `charge.invoice`, which Stripe removed in 2025-03-31.basil, so
 * the webhook endpoint must be created at this same version (launch check, 8.7).
 */
export const STRIPE_API_VERSION = '2024-06-20'

export type CheckoutRequest = {
  mode: 'subscription' | 'payment'
  /** US cents */
  amount: number
  /** what an interval of a subscription is */
  interval?: 'month' | 'year'
  userId: string
  plan: string
  successUrl: string
  cancelUrl: string
}

export type StripeApi = {
  findProduct: (id: string) => Promise<boolean>
  createProduct: (id: string, name: string) => Promise<void>
  createCheckout: (request: CheckoutRequest) => Promise<{ url: string }>
  /** Ends a subscription now. One already gone is not an error. */
  cancelSubscription: (id: string) => Promise<void>
  /** Stripe's hosted page where the customer of this subscription manages it. */
  portalUrl: (subscriptionId: string, returnUrl: string) => Promise<string>
  /** The invoice a payment intent paid, or null for a one-off charge (a dispute names only the intent). */
  invoiceOf: (paymentIntentId: string) => Promise<string | null>
}

/** Stripe's form encoding: nested keys as `a[b][0]`. */
export function encode(value: Record<string, unknown>, prefix = ''): [string, string][] {
  return Object.entries(value).flatMap(([key, item]) => {
    const name = prefix ? `${prefix}[${key}]` : key
    if (item === undefined) return []
    if (Array.isArray(item)) return item.flatMap((v, i) => encode({ [i]: v }, name))
    if (typeof item === 'object' && item !== null)
      return encode(item as Record<string, unknown>, name)
    return [[name, String(item)] as [string, string]]
  })
}

/**
 * The checkout session Stripe is asked for. Card only: the webhook ignores a session that is
 * not yet paid and does not handle the delayed-payment events, so a delayed method would take
 * the money and never give Plus.
 */
export function checkoutBody(request: CheckoutRequest) {
  const price = {
    currency: 'usd',
    product: PRODUCT_ID,
    unit_amount: request.amount,
    ...(request.interval && { recurring: { interval: request.interval } }),
  }
  const meta = { userId: request.userId, plan: request.plan }
  return {
    mode: request.mode,
    payment_method_types: ['card'],
    client_reference_id: request.userId,
    line_items: [{ quantity: 1, price_data: price }],
    metadata: meta,
    ...(request.mode === 'subscription' && { subscription_data: { metadata: meta } }),
    success_url: request.successUrl,
    cancel_url: request.cancelUrl,
  }
}

function realStripe(key: string): StripeApi {
  const call = (method: string, path: string, body?: Record<string, unknown>) =>
    fetch(`https://api.stripe.com/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        'stripe-version': STRIPE_API_VERSION,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: body ? new URLSearchParams(encode(body)) : undefined,
    })
  return {
    async findProduct(id) {
      const response = await call('GET', `/products/${id}`)
      if (response.status === 404) return false
      if (!response.ok) throw new Error(`Stripe: ${response.status}`)
      return true
    },
    async createProduct(id, name) {
      const response = await call('POST', '/products', { id, name })
      if (!response.ok) throw new Error(`Stripe: ${response.status}`)
    },
    async cancelSubscription(id) {
      const response = await call('DELETE', `/subscriptions/${id}`)
      if (!response.ok && response.status !== 404) throw new Error(`Stripe: ${response.status}`)
    },
    async invoiceOf(paymentIntentId) {
      const response = await call('GET', `/payment_intents/${paymentIntentId}`)
      if (!response.ok) throw new Error(`Stripe: ${response.status}`)
      return ((await response.json()) as { invoice?: string | null }).invoice ?? null
    },
    async portalUrl(subscriptionId, returnUrl) {
      const found = await call('GET', `/subscriptions/${subscriptionId}`)
      if (!found.ok) throw new Error(`Stripe: ${found.status}`)
      const { customer } = (await found.json()) as { customer: string }
      const response = await call('POST', '/billing_portal/sessions', {
        customer,
        return_url: returnUrl,
      })
      if (!response.ok) throw new Error(`Stripe: ${response.status}`)
      return ((await response.json()) as { url: string }).url
    },
    async createCheckout(request) {
      const response = await call('POST', '/checkout/sessions', checkoutBody(request))
      if (!response.ok) throw new Error(`Stripe: ${response.status}`)
      const session = (await response.json()) as { url?: string }
      if (!session.url) throw new Error('Stripe: no checkout address')
      return { url: session.url }
    },
  }
}

/** A Stripe that does nothing real, and remembers what it was asked. */
export function stubStripe() {
  const products = new Set<string>()
  /** every createProduct call, so a test can see a second one */
  const created: string[] = []
  const checkouts: CheckoutRequest[] = []
  const cancelled: string[] = []
  /** payment intent to the invoice it paid, set by a test */
  const invoices = new Map<string, string>()
  const stripe: StripeApi = {
    findProduct: async (id) => products.has(id),
    createProduct: async (id) => {
      created.push(id)
      products.add(id)
    },
    cancelSubscription: async (id) => void cancelled.push(id),
    portalUrl: async (_id, returnUrl) => `${returnUrl}?portal=stub`,
    invoiceOf: async (intent) => invoices.get(intent) ?? null,
    async createCheckout(request) {
      checkouts.push(request)
      // the amount is in the address, so a test can see what would have been charged
      const url = new URL(request.successUrl)
      url.search = new URLSearchParams({
        checkout: 'stub',
        plan: request.plan,
        amount: String(request.amount),
      }).toString()
      return { url: url.toString() }
    },
  }
  return { stripe, products, created, checkouts, cancelled, invoices }
}

/** The Stripe for this process: the real one when a key is set, else the stub. */
export function stripeApi(): StripeApi {
  const key = secret('STRIPE_SECRET_KEY')
  return key ? realStripe(key) : stubStripe().stripe
}

export const hasStripeKey = () => Boolean(secret('STRIPE_SECRET_KEY'))
