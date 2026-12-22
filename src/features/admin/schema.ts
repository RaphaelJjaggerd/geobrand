// The audit log (PRD §3.3, §3.9). drizzle-kit reads this file, so no `~/` imports.
import { jsonb, pgTable, text } from 'drizzle-orm/pg-core'

import { at, id } from '../../shared/db/columns.ts'
import { user } from '../../shared/db/schema.ts'

/** What the log stores: plain JSON, so it crosses to the browser. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

/**
 * Every admin change, with the state before and after. `adminId` goes null when
 * that admin's account is deleted: the history stays.
 */
export const auditLog = pgTable('audit_log', {
  id: id(),
  adminId: text('admin_id').references(() => user.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  target: text('target').notNull(),
  before: jsonb('before').$type<Json>(),
  after: jsonb('after').$type<Json>(),
  createdAt: at('created_at').notNull().defaultNow(),
})

/** The launch email's queue (PRD §3.15): one row per account on the waitlist at go-live. */
export const launchMails = pgTable('launch_mails', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  // set just before the message first goes; null = still to send. With `failedAt` too, the
  // last try got no answer
  sentAt: at('sent_at'),
  failedAt: at('failed_at'),
})
