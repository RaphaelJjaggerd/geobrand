// What the browser may send to the play functions. Anything else is dropped.
import { z } from 'zod'

const playId = z.int().positive()

export const startInput = z.object({
  mode: z.literal('daily'),
  date: z.iso.date(),
  tz: z.string().max(64).optional(),
})

export const dayInput = startInput.pick({ date: true })

export const playInput = z.object({ playId })

/** The refusal for a second hint; the server throws it and the screen matches it. */
export const OUT_OF_HINTS = 'You are out of free hints'

export const hintInput = z.object({ playId, idx: z.int().min(0).max(4) })

export const guessInput = z
  .object({
    playId,
    idx: z.int().min(0).max(4),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
  })
  .refine((g) => (g.lat === undefined) === (g.lon === undefined), 'a pin needs both lat and lon')

export const REPORT_REASONS = ['country', 'region', 'founded', 'other'] as const

/** The refusals for a report; the server throws them and the screen matches them. */
export const ALREADY_REPORTED = 'You have already reported this answer'
export const REPORT_LIMIT = 'You have sent all the reports you can today'

export const reportInput = z.object({
  entryId: z.int().positive(),
  reason: z.enum(REPORT_REASONS),
  note: z.string().max(300).default(''),
  date: z.iso.date(),
})
