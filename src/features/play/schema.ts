// The game's content tables (PRD §3.3). drizzle-kit and the seed script (plain
// `node`) read this file, so no `~/` imports.
import {
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core'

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
  json: jsonb('json').$type<{ round1Date: string }>().notNull(),
})
