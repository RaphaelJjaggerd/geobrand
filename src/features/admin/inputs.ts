import { z } from 'zod'

/** Entries per page of the Entries screen. */
export const ENTRIES_PAGE_SIZE = 50

const blank = (value: unknown) => (value === '' ? undefined : value)
// a search such as 2022 reaches here as a number, once the address bar's JSON is read
const text = z.coerce.string().trim().max(100)
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional())

/** The Entries screen's search and filters (PRD §3.9); every field narrows the list. */
export const entriesFilter = z.object({
  search: optional(text),
  kind: optional(z.enum(['brand', 'athlete'])),
  category: optional(text),
  label: optional(text),
  tier: optional(z.coerce.number().pipe(z.union([z.literal(1), z.literal(2), z.literal(3)]))),
  country: optional(text),
  status: optional(z.enum(['live', 'review', 'hidden'])),
  /** Brands with neither an uploaded logo nor a domain to look one up by. */
  noLogo: z.boolean().optional(),
  page: z.int().positive().default(1),
})
export type EntriesFilter = z.input<typeof entriesFilter>

const categoryName = z.string().trim().min(1).max(60)
export const categoryAdd = z.object({ name: categoryName })
export const categoryRename = z.object({ id: z.int().positive(), name: categoryName })
export const categoryOrder = z.object({ ids: z.array(z.int().positive()).max(500) })
