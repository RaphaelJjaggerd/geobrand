// The game's content tables (PRD §3.3). drizzle-kit and the seed script (plain
// `node`) read this file, so no `~/` imports.
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

// The account feature's table, through the schema index. The index re-exports
// this file too: the cycle is safe because `user` is read only inside `references`.
import { user } from '../../shared/db/schema.ts'

const id = () => integer('id').primaryKey().generatedByDefaultAsIdentity()
const at = (name: string) => timestamp(name, { withTimezone: true })
const createdAt = () => at('created_at').notNull().defaultNow()

export const categories = pgTable('categories', {
  id: id(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  sortOrder: integer('sort_order').notNull(),
})

export const entries = pgTable('entries', {
  id: id(),
  name: text('name').notNull(),
  initials: text('initials').notNull(),
  kind: text('kind', { enum: ['brand', 'athlete'] }).notNull(),
  label: text('label').notNull(),
  category: text('category')
    .notNull()
    .references(() => categories.slug),
  tier: integer('tier').$type<1 | 2 | 3>().notNull(),
  year: integer('year').notNull(),
  // based in, or born in
  city: text('city').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  country: text('country').notNull(),
  region: text('region').notNull(),
  // founded elsewhere
  originCity: text('origin_city'),
  originLat: doublePrecision('origin_lat'),
  originLon: doublePrecision('origin_lon'),
  originCountry: text('origin_country'),
  originRegion: text('origin_region'),
  domain: text('domain'),
  logoKey: text('logo_key'),
  logoHidden: boolean('logo_hidden').notNull().default(false),
  status: text('status', { enum: ['live', 'review', 'hidden'] })
    .notNull()
    .default('live'),
  checkedAt: date('checked_at'),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: at('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

export const rounds = pgTable('rounds', {
  id: id(),
  date: date('date').notNull().unique(),
  number: integer('number').notNull(),
  entryIds: integer('entry_ids').array().notNull(),
  source: text('source', { enum: ['auto', 'manual'] }).notNull(),
  locked: boolean('locked').notNull().default(false),
  flagged: boolean('flagged').notNull().default(false),
  createdAt: createdAt(),
})

/** One row, id 1. Later cards add their keys to the JSON. */
export const settings = pgTable('settings', {
  id: integer('id').primaryKey(),
  json: jsonb('json')
    .$type<{ round1Date: string; timerSeconds?: number; reportsPerDay?: number }>()
    .notNull(),
})

// a deleted user's plays and guesses stay (PRD §3.3)
const userId = () => text('user_id').references(() => user.id, { onDelete: 'set null' })

export const plays = pgTable(
  'plays',
  {
    id: id(),
    userId: userId(),
    roundId: integer('round_id').references(() => rounds.id),
    mode: text('mode', { enum: ['daily', 'archive', 'practice', 'places'] }).notNull(),
    startedAt: at('started_at').notNull(),
    finishedAt: at('finished_at'),
    total: integer('total').notNull().default(0),
    hintsUsed: integer('hints_used').notNull().default(0),
    clientDate: date('client_date').notNull(),
    tz: text('tz'),
    ipCountry: text('ip_country'),
    // set for brands practice; null where roundId gives the entries
    entryIds: integer('entry_ids').array(),
  },
  (table) => [
    uniqueIndex('plays_daily_once')
      .on(table.userId, table.roundId)
      .where(sql`${table.mode} = 'daily'`),
  ],
)

/** One row per entry shown: made when it is shown, filled once when it is guessed. */
export const guesses = pgTable(
  'guesses',
  {
    id: id(),
    playId: integer('play_id')
      .notNull()
      .references(() => plays.id, { onDelete: 'cascade' }),
    userId: userId(),
    entryId: integer('entry_id')
      .notNull()
      .references(() => entries.id),
    idx: integer('idx').notNull(),
    shownAt: at('shown_at').notNull(),
    guessedAt: at('guessed_at'),
    lat: doublePrecision('lat'),
    lon: doublePrecision('lon'),
    pinCountry: text('pin_country'),
    pinRegion: text('pin_region'),
    kmOff: doublePrecision('km_off'),
    matchedAnswer: text('matched_answer', { enum: ['base', 'origin'] }),
    points: integer('points'),
    hinted: boolean('hinted').notNull().default(false),
    timedOut: boolean('timed_out').notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    unique('guesses_play_idx').on(table.playId, table.idx),
    index('guesses_entry_idx').on(table.entryId),
    index('guesses_user_idx').on(table.userId, table.createdAt),
    index('guesses_play_id_idx').on(table.playId),
  ],
)

/** A player's report that an answer is wrong. A deleted user's reports go with them (PRD §3.3). */
export const reports = pgTable(
  'reports',
  {
    id: id(),
    entryId: integer('entry_id')
      .notNull()
      .references(() => entries.id),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason', { enum: ['country', 'region', 'founded', 'other'] }).notNull(),
    note: text('note'),
    status: text('status', { enum: ['open', 'fixed', 'rejected'] })
      .notNull()
      .default('open'),
    // the player's local day, which the daily limit counts
    clientDate: date('client_date').notNull(),
    resolvedNote: text('resolved_note'),
    createdAt: createdAt(),
    resolvedAt: at('resolved_at'),
  },
  (table) => [unique('reports_user_entry').on(table.userId, table.entryId)],
)
