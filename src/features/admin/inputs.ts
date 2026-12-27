import { z } from 'zod'

import { countryName } from '~/core/countries'
import { FACT_MAX } from '~/core/fact'
import { PLAY_MODES, type PlayMode } from '~/core/play-mode'

/** Entries per page of the Entries screen. */
export const ENTRIES_PAGE_SIZE = 50

const blank = (value: unknown) => (value === '' ? undefined : value)
// Postgres refuses a null byte in text
const noNullByte = (value: string) => !value.includes('\0')
// a search such as 2022 reaches here as a number, once the address bar's JSON is read
const text = z.coerce.string().trim().max(100).refine(noNullByte)
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional())
// a filter comes from the address bar, where anything can be typed: a bad one is ignored
const filtering = <T extends z.ZodType>(schema: T) => optional(schema).catch(undefined)

/** The Entries screen's search and filters (PRD §3.9); every field narrows the list. */
export const entriesFilter = z.object({
  search: filtering(text),
  kind: filtering(z.enum(['brand', 'athlete'])),
  category: filtering(text),
  label: filtering(text),
  tier: filtering(z.coerce.number().pipe(z.union([z.literal(1), z.literal(2), z.literal(3)]))),
  country: filtering(text),
  status: filtering(z.enum(['live', 'review', 'hidden'])),
  /** Brands with neither an uploaded logo nor a domain to look one up by. */
  noLogo: z.boolean().optional().catch(undefined),
  page: z.int().positive().default(1).catch(1),
})
export type EntriesFilter = z.input<typeof entriesFilter>

/** Players per page of the Players screen. */
export const PLAYERS_PAGE_SIZE = 50

/** The Players screen's search: part of an email or a nickname. */
export const playersFilter = z.object({
  search: filtering(text),
  page: z.int().positive().default(1).catch(1),
})
export type PlayersFilter = z.input<typeof playersFilter>

/** Payments per page of the Payments screen. */
export const PAYMENTS_PAGE_SIZE = 50

/** The Payments screen's filters (PRD §3.9); a bad one in the address bar is ignored. */
export const paymentsFilter = z.object({
  provider: filtering(z.enum(['stripe', 'paystack'])),
  status: filtering(z.enum(['paid', 'refunded', 'disputed'])),
  page: z.int().positive().default(1).catch(1),
})
export type PaymentsFilter = z.input<typeof paymentsFilter>

// the auth library makes the ids, so they are text
export const playerId = z.object({ id: z.string().min(1).max(100).refine(noNullByte) })
/** Clearing the test data takes the word, typed. */
export const clearTestDataInput = z.object({ confirm: z.literal('CLEAR') })

/** A ban may carry a short reason only the admin reads; empty counts as none. */
export const BAN_REASON_MAX = 200
export const playerBan = playerId.extend({
  banned: z.boolean(),
  reason: z
    .string()
    .trim()
    .max(BAN_REASON_MAX)
    .refine(noNullByte)
    .transform((text) => text || null)
    .optional(),
})

const place = {
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
}
const requiredText = z.string().trim().min(1).max(100)

/** An entry to create (no `id`) or save (PRD §3.9). Regions are never given: `hit` finds them. */
export const entrySave = z
  .object({
    id: z.int().positive().optional(),
    name: requiredText,
    /** Left out, it is made from the name. */
    initials: optional(z.string().trim().min(1).max(4)),
    kind: z.enum(['brand', 'athlete']),
    label: requiredText,
    category: requiredText,
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    year: z.int().min(1000).max(2100),
    city: requiredText,
    ...place,
    country: requiredText,
    // founded elsewhere: all four, or none
    originCity: optional(requiredText),
    originLat: place.lat.optional(),
    originLon: place.lon.optional(),
    originCountry: optional(requiredText),
    domain: optional(z.string().trim().max(100)),
    notes: optional(z.string().trim().max(1000)),
    /** One or two sentences for the result screen. */
    fact: optional(z.string().trim().max(FACT_MAX)),
  })
  .refine(
    (e) =>
      [e.originCity, e.originLat, e.originLon, e.originCountry].every((v) => v === undefined) ||
      [e.originCity, e.originLat, e.originLon, e.originCountry].every((v) => v !== undefined),
    { message: 'The founding place needs a city, a country and a point' },
  )
export type EntrySave = z.input<typeof entrySave>

/** A CSV file of entries; `save` false only previews it. */
export const entriesImport = z.object({
  csv: z.string().max(5_000_000),
  save: z.boolean().optional(),
})

export const entryId = z.object({ id: z.int().positive().optional() })
export const entryStatus = z.object({
  id: z.int().positive(),
  status: z.enum(['live', 'review', 'hidden']),
})

/** The largest logo upload, in bytes. */
export const LOGO_MAX_BYTES = 500_000
export const logoUpload = z.object({
  id: z.int().positive(),
  contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  /** The file, base64 encoded. */
  data: z
    .string()
    .min(1)
    .max(Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 8),
})
const line = (max: number) => z.string().trim().min(1).max(max)
export const contestSave = z.object({
  /** Absent for a new contest. */
  id: z.int().positive().optional(),
  /** The join code. Saved in capitals, so it is unique in any case. */
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{3,20}$/, 'A code is 3 to 20 letters and numbers'),
  partnerName: line(80),
  prize: line(500),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .refine((code) => countryName(code) !== null, 'Not a country code'),
  city: line(60),
  firstDay: z.iso.date(),
  lastDay: z.iso.date(),
  winnersPerDay: z.union([z.literal(1), z.literal(2)]),
  claimDays: z.int().min(1).max(365),
  terms: line(5000),
})
export const logoRemove = z.object({ id: z.int().positive() })
export const logoHidden = z.object({ id: z.int().positive(), hidden: z.boolean() })

const categoryName = z.string().trim().min(1).max(60)
export const categoryAdd = z.object({ name: categoryName })
export const categoryRename = z.object({ id: z.int().positive(), name: categoryName })
export const categoryOrder = z.object({ ids: z.array(z.int().positive()).max(500) })

/** A day of the Rounds calendar, as an ISO date. */
export const roundDay = z.object({ date: z.iso.date() })
export const roundSwap = roundDay.extend({
  idx: z.int().min(0).max(4),
  entryId: z.int().positive(),
})
export const roundLock = roundDay.extend({ locked: z.boolean() })

/** Fix an entry: its open reports are resolved and it goes back to live. */
export const reviewFix = z.object({
  id: z.int().positive(),
  note: optional(z.string().trim().max(500)),
})
/** Ask for a factcheck run: of these entries, or of all of them. */
export const factcheckRequest = z.object({ ids: optional(z.array(z.int().positive()).max(2000)) })
export const reviewReject = z.object({
  reportId: z.int().positive(),
  note: optional(z.string().trim().max(500)),
})

/** Plus by hand: a month, a year or for life (PRD §3.9, OQ7). */
export const plusGrant = z.object({
  userId: playerId.shape.id,
  kind: z.enum(['monthly', 'yearly', 'lifetime']),
})
export type PlusGrant = z.infer<typeof plusGrant>
export const plusRevoke = z.object({ id: z.int().positive() })
export type PlusRevoke = z.infer<typeof plusRevoke>

export const roomId = z.object({ id: z.int().positive() })

export const contestRef = z.object({ contestId: z.int().positive() })
export const contestPrize = z.object({
  contestId: z.int().positive(),
  userId: z.string().min(1),
  prize: line(500),
})
export const contestDisqualify = z.object({
  contestId: z.int().positive(),
  userId: z.string().min(1),
  reason: line(300),
})

/** The kind of play the Analytics screen is read for; daily unless one is chosen. */
export const DEFAULT_MODE: PlayMode = 'daily'
/** The ranges of days the dashboard can show; 30 unless one is chosen. */
export const RANGES = [7, 30, 90] as const
export type Range = (typeof RANGES)[number]
export const DEFAULT_RANGE: Range = 30
export const analyticsFilter = z.object({
  mode: z.enum(PLAY_MODES).catch(DEFAULT_MODE),
  days: z.coerce
    .number()
    .refine((n): n is Range => (RANGES as readonly number[]).includes(n))
    .catch(DEFAULT_RANGE),
})
