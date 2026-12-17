// The Plus page's read (PRD §3.7): what each plan costs now, from the price settings, for
// each provider, which provider the player sees first, and whether they already have Plus.
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { FREE_ARCHIVE_DAYS, providerFor } from '~/core/plus'
import { hasPlus } from '~/shared/db/plus'
import { readSettings } from '~/shared/db/settings'

import { subscriptionOf } from './checkout.server'

type Db = PostgresJsDatabase<Record<string, unknown>>

/** The Plus plans, in the order the page shows them. The M-Pesa passes are not among them. */
const PLUS_PLANS = ['monthly', 'yearly', 'lifetime'] as const

export async function plusPage(
  db: Db,
  { userId, now }: { userId: string; now: Date },
  country: string | null = null,
) {
  const { prices, practicePerDay, flags, preview } = await readSettings(db)
  // a plan with no price in the currency is not on sale
  const offer = (currency: 'USD' | 'KES') =>
    PLUS_PLANS.flatMap((id) => {
      const amount = prices[id][currency]
      return amount === undefined ? [] : [{ id, amount }]
    })
  // Kenya is charged in shillings when all three plans have a price in them, else in dollars
  const kes = offer('KES')
  const paystackKes = country === 'KE' && kes.length === PLUS_PLANS.length
  return {
    plus: await hasPlus(db, userId, now),
    // nothing is sold during the preview (§3.15)
    onSale: !preview,
    // a subscription to manage on its provider's page
    manage: (await subscriptionOf(db, userId)) !== null,
    // the free amounts the perks set Plus against
    practicePerDay,
    archiveDays: FREE_ARCHIVE_DAYS,
    // Paystack is offered only while the owner's flag is on; off, there is Stripe and no switch
    paystack: flags.paystack,
    // the provider shown first; the player can switch to the other
    provider: flags.paystack ? providerFor(country) : ('stripe' as const),
    // amounts in the smallest unit of the currency
    offers: {
      stripe: { currency: 'USD' as const, plans: offer('USD') },
      paystack: paystackKes
        ? { currency: 'KES' as const, plans: kes }
        : { currency: 'USD' as const, plans: offer('USD') },
    },
  }
}
