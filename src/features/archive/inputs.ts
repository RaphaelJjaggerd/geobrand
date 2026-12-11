import { z } from 'zod'

/** The player's local date, and for a later page the date to list back from. */
export const archiveInput = z.object({ date: z.iso.date(), before: z.iso.date().optional() })
