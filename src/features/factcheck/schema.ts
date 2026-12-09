// The factcheck tables (PRD §3.10). drizzle-kit reads this file, so no `~/` imports.
import { integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core'

import { at } from '../../shared/db/columns.ts'
import { entries } from '../../shared/db/schema.ts'

/** One difference between an entry and Wikidata, shown in the review queue. */
export type Finding = { check: string; ours: string; wikidata: string; kmOff?: number }

/**
 * The latest factcheck of an entry. `mismatch` puts the entry in the review queue;
 * `error` means the entry was not checked (it never counts as checked); `ok` and
 * `fixed` (the owner dealt with the mismatch) do not.
 */
export const factchecks = pgTable('factchecks', {
  entryId: integer('entry_id')
    .primaryKey()
    .references(() => entries.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['ok', 'mismatch', 'error', 'fixed'] }).notNull(),
  item: text('item'),
  findings: jsonb('findings').$type<Finding[]>().notNull(),
  checkedAt: at('checked_at').notNull(),
})

/** Wikidata answers by request URL; an answer older than the job's maximum age is asked again. */
export const wikidataCache = pgTable('wikidata_cache', {
  url: text('url').primaryKey(),
  body: jsonb('body').notNull(),
  fetchedAt: at('fetched_at').notNull(),
})
