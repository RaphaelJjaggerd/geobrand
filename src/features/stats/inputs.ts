// What the browser may send to the stats functions.
import { z } from 'zod'

/** The player's local date: whether their streak still stands, and which day's leaderboard. */
export const statsInput = z.object({ date: z.iso.date() })
