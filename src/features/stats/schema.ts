// The nightly numbers (PRD §3.3), written by `rollup.server.ts`. drizzle-kit reads this
// file, so no `~/` imports.
import { date, doublePrecision, integer, pgTable } from 'drizzle-orm/pg-core'

import { at } from '../../shared/db/columns.ts'
import { entries } from '../../shared/db/schema.ts'

/** How players have done on each entry, over every guess ever filled. */
export const entryStats = pgTable('entry_stats', {
  entryId: integer('entry_id')
    .primaryKey()
    .references(() => entries.id, { onDelete: 'cascade' }),
  plays: integer('plays').notNull(),
  countryPct: integer('country_pct').notNull(),
  regionPct: integer('region_pct').notNull(),
  // null where nobody placed a pin
  avgKm: doublePrecision('avg_km'),
  updatedAt: at('updated_at').notNull(),
})

/** One UTC day of play. */
export const dailyStats = pgTable('daily_stats', {
  date: date('date').primaryKey(),
  players: integer('players').notNull(),
  newPlayers: integer('new_players').notNull(),
  plays: integer('plays').notNull(),
  finished: integer('finished').notNull(),
  // null where no scored round was finished
  avgScore: integer('avg_score'),
  signups: integer('signups').notNull(),
  // both from payments, which arrive with 6.2; revenue is in US cents
  plusBuys: integer('plus_buys').notNull().default(0),
  revenue: integer('revenue').notNull().default(0),
})
