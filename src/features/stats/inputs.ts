// What the browser may send to the stats functions.
import { z } from 'zod'

/** The player's local date, which says whether their streak still stands. */
export const statsInput = z.object({ date: z.iso.date() })
