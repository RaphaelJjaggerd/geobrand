// What counts as a Plus start (PRD §3.9). Server only; `jobs.ts` reads this through the rollup,
// so no `~/` imports.
import { and, eq, sql } from 'drizzle-orm'

import { payments } from './schema.ts'

/** A buy is the first paid payment of its Plus; a renewal is a later payment on the same entitlement. */
export const isPlusBuy = and(
  eq(payments.status, 'paid'),
  sql`not exists (select 1 from payments earlier where earlier.entitlement_id = ${payments.entitlementId} and earlier.id < ${payments.id})`,
)
