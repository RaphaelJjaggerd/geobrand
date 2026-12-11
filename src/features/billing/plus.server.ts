// The Plus page's read (PRD §3.7): what each plan costs now, from the price settings, and
// whether the player already has Plus. Buying arrives in M6.
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { FREE_ARCHIVE_DAYS } from '~/core/plus'
import { hasPlus } from '~/shared/db/plus'
import { readSettings } from '~/shared/db/settings'

import { subscriptionOf } from './checkout.server'

type Db = PostgresJsDatabase<Record<string, unknown>>

/** The Plus plans, in the order the page shows them. */
const PLUS_PLANS = ['monthly', 'yearly', 'lifetime'] as const

export async function plusPage(db: Db, { userId, now }: { userId: string; now: Date }) {
  const { prices, practicePerDay } = await readSettings(db)
  return {
    plus: await hasPlus(db, userId, now),
    // a Stripe subscription to manage on Stripe's page
    manage: (await subscriptionOf(db, userId, now)) !== null,
    // the free amounts the perks set Plus against
    practicePerDay,
    archiveDays: FREE_ARCHIVE_DAYS,
    // US dollars, in cents (Stripe's); a plan with no price set is not on sale
    plans: PLUS_PLANS.flatMap((id) => {
      const cents = prices[id].USD
      return cents === undefined ? [] : [{ id, cents }]
    }),
  }
}
