// The contests table (PRD §3.15). drizzle-kit reads this file, so no `~/` imports.
import { date, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'

import { at, createdAt, id } from '../../shared/db/columns.ts'
import { user } from '../../shared/db/schema.ts'

/** A partner's prize competition on the daily round. `code` is the join code, in capitals. */
export const contests = pgTable(
  'contests',
  {
    id: id(),
    code: text('code').notNull(),
    partnerName: text('partner_name').notNull(),
    prize: text('prize').notNull(),
    // two letters, to compare with the IP country of a joining player
    country: text('country').notNull(),
    city: text('city').notNull(),
    firstDay: date('first_day').notNull(),
    lastDay: date('last_day').notNull(),
    winnersPerDay: integer('winners_per_day').notNull(),
    claimDays: integer('claim_days').notNull(),
    terms: text('terms').notNull(),
    logoKey: text('logo_key'),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex('contests_code_idx').on(table.code)],
)

/**
 * A player's membership of a contest (PRD §3.15): one per person per contest. `joinedAt` is
 * when a play started counting. A membership goes with its contest or its account.
 */
export const contestMembers = pgTable(
  'contest_members',
  {
    id: id(),
    contestId: integer('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    joinedAt: createdAt(),
    // set by an admin (9.7); a disqualified member is left off every board
    disqualifiedAt: at('disqualified_at'),
    disqualifiedReason: text('disqualified_reason'),
  },
  (table) => [uniqueIndex('contest_members_one_idx').on(table.contestId, table.userId)],
)
