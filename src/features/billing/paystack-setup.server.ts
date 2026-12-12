// The Paystack setup command (PRD §3.7): a plan for each subscription price in settings.
// Safe to run again. `scripts/paystack-setup.ts` reads this file, so no `~/` imports.
import type { Settings } from '../../core/settings.ts'
import type { PaystackApi, PaystackInterval } from '../../shared/platform/paystack.ts'

/**
 * What the owner's Paystack account (registered in Kenya) can charge: KES and USD (OQ3,
 * answered 2026-12-12). A currency with no price set is simply not offered.
 */
export const PAYSTACK_CURRENCIES = ['KES', 'USD'] as const

export const PAYSTACK_PLANS = {
  monthly: 'monthly',
  yearly: 'annually',
} as const satisfies Record<string, PaystackInterval>

/** A plan's name says its plan, currency and amount, so a changed price is a new plan. */
export const planName = (plan: keyof typeof PAYSTACK_PLANS, currency: string, amount: number) =>
  `plus-${plan}-${currency}-${amount}`

/** The code of the plan for this price, made if it does not exist yet. */
export async function ensurePlan(
  paystack: PaystackApi,
  plan: keyof typeof PAYSTACK_PLANS,
  currency: string,
  amount: number,
) {
  const name = planName(plan, currency, amount)
  const interval = PAYSTACK_PLANS[plan]
  const found = await paystack.findPlan(name, amount, interval)
  if (found) return { code: found, created: false }
  return { code: await paystack.createPlan({ name, amount, currency, interval }), created: true }
}

/** Makes the plan for every subscription price that is set. Returns how many it made. */
export async function setupPaystack(paystack: PaystackApi, prices: Settings['prices']) {
  let made = 0
  for (const plan of Object.keys(PAYSTACK_PLANS) as (keyof typeof PAYSTACK_PLANS)[])
    for (const currency of PAYSTACK_CURRENCIES) {
      const amount = prices[plan][currency]
      if (amount === undefined) continue
      if ((await ensurePlan(paystack, plan, currency, amount)).created) made++
    }
  return made
}
