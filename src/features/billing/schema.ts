// The entitlements table (PRD §3.3). drizzle-kit and the seed script (plain `node`)
// read this file, so no `~/` imports.
import { index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'

// The account feature's table, through the schema index. The index re-exports
// this file too: the cycle is safe because `user` is read only inside `references`.
import { at, createdAt, id } from '../../shared/db/columns.ts'
import { user } from '../../shared/db/schema.ts'

/** What gives a user Plus (PRD §3.7). A deleted user's entitlements go with them. */
export const entitlements = pgTable(
  'entitlements',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['monthly', 'yearly', 'lifetime', 'pass30', 'pass365'] }).notNull(),
    provider: text('provider', { enum: ['stripe', 'paystack', 'admin'] }).notNull(),
    // the provider's own id; a grant by hand has none
    providerRef: text('provider_ref'),
    // null = lifetime
    activeUntil: at('active_until'),
    // when the provider said the subscription is over (Stripe's `customer.subscription.deleted`,
    // Paystack's `subscription.disable`), set by nothing else: `activeUntil` says how long Plus lasts, this says whether the provider
    // still has a subscription that can charge the player. Null for a one-off and a grant
    subscriptionEndedAt: at('subscription_ended_at'),
    createdAt: createdAt(),
  },
  (table) => [
    index('entitlements_user_id_idx').on(table.userId),
    // a replayed webhook finds its row; a grant by hand has no ref, and nulls differ
    uniqueIndex('entitlements_provider_ref_idx').on(table.provider, table.providerRef),
  ],
)

/**
 * One row per charge (PRD §3.3, §3.7). `userId` is nulled when the user is deleted, so the
 * books keep the money. Idempotent on `(provider, providerRef)`.
 */
export const payments = pgTable(
  'payments',
  {
    id: id(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    provider: text('provider', { enum: ['stripe', 'paystack', 'admin'] }).notNull(),
    // the charge or invoice id
    providerRef: text('provider_ref').notNull(),
    // the currency's smallest unit
    amount: integer('amount').notNull(),
    // three letters, upper case
    currency: text('currency').notNull(),
    kind: text('kind', { enum: ['monthly', 'yearly', 'lifetime', 'pass30', 'pass365'] }).notNull(),
    // the Plus this charge bought: a refund or chargeback ends it
    entitlementId: integer('entitlement_id').references(() => entitlements.id, {
      onDelete: 'set null',
    }),
    status: text('status', { enum: ['paid', 'refunded', 'disputed'] })
      .notNull()
      .default('paid'),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('payments_provider_ref_idx').on(table.provider, table.providerRef),
    index('payments_created_at_idx').on(table.createdAt),
  ],
)
