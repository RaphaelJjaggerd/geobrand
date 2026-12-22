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
  primaryKey,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

import { DEVICES } from '../../core/device.ts'
import { PLAY_MODES } from '../../core/play-mode.ts'
import type { StoredSettings } from '../../core/settings.ts'

// The account feature's table, through the schema index. The index re-exports
// this file too: the cycle is safe because `user` is read only inside `references`.
import { at, createdAt, id } from '../../shared/db/columns.ts'
import { user } from '../../shared/db/schema.ts'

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
  // one short fact for the result screen; `factSource` is the Wikipedia page it came from (null: an admin wrote it)
  fact: text('fact'),
  factSource: text('fact_source'),
  // the admin has removed a fact: while the entry has none, the fill leaves it alone
  factCleared: boolean('fact_cleared').notNull().default(false),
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

/**
 * The home globe's sticker set for one UTC day (PRD D21), kept so the set cannot change
 * after its first caller: a change would show which entries a later round took.
 */
export const homeStickerSets = pgTable('home_sticker_sets', {
  date: date('date').primaryKey(),
  entryIds: integer('entry_ids').array().notNull(),
  createdAt: createdAt(),
})

/** One row, id 1. Later cards add their keys to the JSON. */
export const settings = pgTable('settings', {
  id: integer('id').primaryKey(),
  json: jsonb('json')
    // the round 1 date is the seed's, the rest the Settings screen's
    .$type<StoredSettings & { round1Date: string }>()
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
    mode: text('mode', { enum: PLAY_MODES }).notNull(),
    startedAt: at('started_at').notNull(),
    finishedAt: at('finished_at'),
    total: integer('total').notNull().default(0),
    hintsUsed: integer('hints_used').notNull().default(0),
    clientDate: date('client_date').notNull(),
    tz: text('tz'),
    ipCountry: text('ip_country'),
    // phone, tablet or desktop, from the user-agent; null where none was sent
    device: text('device', { enum: DEVICES }),
    // set for brands practice; null where roundId gives the entries
    entryIds: integer('entry_ids').array(),
    // the player's promoter link (§3.15), kept here when the account is deleted
    ref: text('ref'),
  },
  (table) => [
    uniqueIndex('plays_daily_once')
      .on(table.userId, table.roundId)
      .where(sql`${table.mode} = 'daily'`),
  ],
)

/**
 * What a user used on a local day (PRD §3.3): practice rounds now, ad hints in M8.
 * A deleted user's usage goes with them.
 */
export const dailyUsage = pgTable(
  'daily_usage',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    practiceRounds: integer('practice_rounds').notNull().default(0),
    adHints: integer('ad_hints').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.date] })],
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
    // the rewarded ad hint (OQ12, OQ15): one token per entry, issued, then granted once
    adToken: text('ad_token'),
    adIssuedAt: at('ad_issued_at'),
    adGrantedAt: at('ad_granted_at'),
    // the player's local day the ad is counted on, held from the token's issue
    adDate: date('ad_date'),
    createdAt: createdAt(),
  },
  (table) => [
    unique('guesses_play_idx').on(table.playId, table.idx),
    uniqueIndex('guesses_ad_token_idx').on(table.adToken),
    index('guesses_entry_idx').on(table.entryId),
    index('guesses_user_idx').on(table.userId, table.createdAt),
    index('guesses_play_id_idx').on(table.playId),
  ],
)
