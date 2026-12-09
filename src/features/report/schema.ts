// The reports table (PRD §3.3). drizzle-kit and the seed script (plain `node`)
// read this file, so no `~/` imports.
import { date, integer, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core'

// The account and play features' tables, through the schema index. The index
// re-exports this file too: the cycle is safe because both are read only inside `references`.
import { entries, user } from '../../shared/db/schema.ts'
import { REPORT_REASONS } from './reasons.ts'

const at = (name: string) => timestamp(name, { withTimezone: true })

/** A player's report that an answer is wrong. A deleted user's reports go with them (PRD §3.3). */
export const reports = pgTable(
  'reports',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    entryId: integer('entry_id')
      .notNull()
      .references(() => entries.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason', { enum: REPORT_REASONS }).notNull(),
    note: text('note'),
    status: text('status', { enum: ['open', 'fixed', 'rejected'] })
      .notNull()
      .default('open'),
    // the player's local day, which the daily limit counts
    clientDate: date('client_date').notNull(),
    resolvedNote: text('resolved_note'),
    createdAt: at('created_at').notNull().defaultNow(),
    resolvedAt: at('resolved_at'),
  },
  (table) => [unique('reports_user_entry').on(table.userId, table.entryId)],
)
