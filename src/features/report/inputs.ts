import { z } from 'zod'

import { REPORT_REASONS } from './reasons'

/** The refusals for a report; the server throws them and the screen matches them. */
export const ALREADY_REPORTED = 'You have already reported this answer'
export const REPORT_LIMIT = 'You have sent all the reports you can today'

export const reportInput = z.object({
  entryId: z.int().positive(),
  reason: z.enum(REPORT_REASONS),
  note: z.string().max(300).default(''),
  date: z.iso.date(),
})
