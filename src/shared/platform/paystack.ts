// Paystack behind an interface (PRD §3.7), shared because deleting an account cancels its
// subscription (§3.6). With PAYSTACK_SECRET_KEY set it calls Paystack's REST API; without it,
// a stub that keeps what it was asked, so nothing here needs a real key until the launch
// checklist (8.7). The real calls are written from Paystack's documented shapes and have not
// been run against Paystack.
import { z } from 'zod'

export type PaystackInterval = 'monthly' | 'annually'

export type InitializeRequest = {
  email: string
  /** the currency's smallest unit */
  amount: number
  currency: string
  /** unique per attempt; the verify call and the webhook both name the charge by it */
  reference: string
  /** where Paystack sends the player back to, with the reference added */
  callbackUrl: string
  /** a plan code makes the charge a subscription (the plan's amount wins) */
  plan?: string
  metadata: { userId: string; plan: string }
}

/** A successful charge, from the webhook's `charge.success` or the verify call. */
export type PaystackCharge = {
  reference: string
  amount: number
  /** upper case */
  currency: string
  customerCode: string
  /** set for a subscription's charge, first or renewal */
  planCode: string | null
  /** what checkout stored; a renewal carries none */
  userId: string | null
  plan: 'monthly' | 'yearly' | 'lifetime' | null
}

export type PaystackSubscription = {
  code: string
  nextPaymentDate: Date
  emailToken: string
}

export type PaystackApi = {
  /** The code of the plan with this name, or null. */
  findPlan: (name: string, amount: number, interval: PaystackInterval) => Promise<string | null>
  createPlan: (plan: {
    name: string
    amount: number
    currency: string
    interval: PaystackInterval
  }) => Promise<string>
  initialize: (request: InitializeRequest) => Promise<{ url: string }>
  /** The charge, or null when the transaction is not a success. */
  verify: (reference: string) => Promise<PaystackCharge | null>
  /** The subscription a customer holds on a plan, or null. */
  subscriptionOf: (customerCode: string, planCode: string) => Promise<PaystackSubscription | null>
  /** Paystack's hosted page where the customer of this subscription manages it. */
  manageLink: (code: string) => Promise<string>
  /** Stops a subscription renewing. One already gone is not an error. */
  cancelSubscription: (code: string) => Promise<void>
}

// Paystack's `data` for a transaction, in a webhook and in the verify response alike. Metadata
// is whatever checkout stored; Paystack sends an empty string or null when there is none.
const transaction = z.object({
  status: z.string(),
  reference: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  customer: z.object({ customer_code: z.string() }),
  plan: z.object({ plan_code: z.string().optional() }).nullish(),
  metadata: z.unknown(),
})

const stored = z.object({
  userId: z.string(),
  plan: z.enum(['monthly', 'yearly', 'lifetime']),
})

/** The charge in a transaction's `data`; null for one that is not a success. Throws on a bad shape. */
export function parseCharge(data: unknown): PaystackCharge | null {
  const parsed = transaction.parse(data)
  if (parsed.status !== 'success') return null
  const meta = stored.safeParse(parsed.metadata)
  return {
    reference: parsed.reference,
    amount: parsed.amount,
    currency: parsed.currency.toUpperCase(),
    customerCode: parsed.customer.customer_code,
    planCode: parsed.plan?.plan_code ?? null,
    userId: meta.success ? meta.data.userId : null,
    plan: meta.success ? meta.data.plan : null,
  }
}

const subscription = z.object({
  subscription_code: z.string(),
  next_payment_date: z.string(),
  email_token: z.string(),
})

function toSubscription(data: unknown): PaystackSubscription {
  const parsed = subscription.parse(data)
  return {
    code: parsed.subscription_code,
    nextPaymentDate: new Date(parsed.next_payment_date),
    emailToken: parsed.email_token,
  }
}

function realPaystack(key: string): PaystackApi {
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`https://api.paystack.co${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`Paystack: ${response.status}`)
    return ((await response.json()) as { data: unknown }).data
  }
  const list = z.array(z.object({ name: z.string(), plan_code: z.string(), currency: z.string() }))
  return {
    async findPlan(name, amount, interval) {
      const query = new URLSearchParams({ perPage: '100', amount: String(amount), interval })
      const plans = list.parse(await call('GET', `/plan?${query}`))
      return plans.find((plan) => plan.name === name)?.plan_code ?? null
    },
    async createPlan({ name, amount, currency, interval }) {
      const created = z
        .object({ plan_code: z.string() })
        .parse(await call('POST', '/plan', { name, amount, currency, interval }))
      return created.plan_code
    },
    async initialize(request) {
      const started = z.object({ authorization_url: z.string() }).parse(
        await call('POST', '/transaction/initialize', {
          email: request.email,
          amount: request.amount,
          currency: request.currency,
          reference: request.reference,
          callback_url: request.callbackUrl,
          metadata: request.metadata,
          ...(request.plan && { plan: request.plan }),
        }),
      )
      return { url: started.authorization_url }
    },
    async verify(reference) {
      return parseCharge(await call('GET', `/transaction/verify/${encodeURIComponent(reference)}`))
    },
    async subscriptionOf(customerCode, planCode) {
      const query = new URLSearchParams({ customer: customerCode, plan: planCode, perPage: '1' })
      const found = z.array(z.unknown()).parse(await call('GET', `/subscription?${query}`))
      return found[0] === undefined ? null : toSubscription(found[0])
    },
    async manageLink(code) {
      const link = z
        .object({ link: z.string() })
        .parse(await call('GET', `/subscription/${encodeURIComponent(code)}/manage/link`))
      return link.link
    },
    async cancelSubscription(code) {
      const found = toSubscription(await call('GET', `/subscription/${encodeURIComponent(code)}`))
      await call('POST', '/subscription/disable', { code, token: found.emailToken })
    },
  }
}

/** A Paystack that does nothing real, and remembers what it was asked. */
export function stubPaystack() {
  /** plan name to its code */
  const plans = new Map<string, string>()
  const created: { name: string; amount: number; currency: string; interval: string }[] = []
  const initialized: InitializeRequest[] = []
  /** what a verify call returns, by reference; set by a test */
  const transactions = new Map<string, PaystackCharge>()
  /** subscriptions by customer and plan, set by a test */
  const subscriptions = new Map<string, PaystackSubscription>()
  const cancelled: string[] = []
  const paystack: PaystackApi = {
    findPlan: async (name) => plans.get(name) ?? null,
    async createPlan(plan) {
      created.push(plan)
      const code = `PLN_${plans.size + 1}`
      plans.set(plan.name, code)
      return code
    },
    async initialize(request) {
      initialized.push(request)
      // the amount is in the address, so a test can see what would have been charged
      const url = new URL(request.callbackUrl)
      url.search = new URLSearchParams({
        checkout: 'stub',
        reference: request.reference,
        amount: String(request.amount),
        currency: request.currency,
        ...(request.plan && { plan: request.plan }),
      }).toString()
      return { url: url.toString() }
    },
    verify: async (reference) => transactions.get(reference) ?? null,
    subscriptionOf: async (customerCode, planCode) =>
      subscriptions.get(`${customerCode}:${planCode}`) ?? null,
    manageLink: async (code) => `https://paystack.test/manage/${code}`,
    cancelSubscription: async (code) => void cancelled.push(code),
  }
  return { paystack, plans, created, initialized, transactions, subscriptions, cancelled }
}

/** The Paystack for this process: the real one when a key is set, else the stub. */
export function paystackApi(): PaystackApi {
  const key = process.env.PAYSTACK_SECRET_KEY
  return key ? realPaystack(key) : stubPaystack().paystack
}

export const hasPaystackKey = () => Boolean(process.env.PAYSTACK_SECRET_KEY)
