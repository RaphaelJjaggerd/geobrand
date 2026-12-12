// What the browser may send to the play functions. Anything else is dropped.
import { z } from 'zod'

const playId = z.int().positive()

const date = z.iso.date()
const tz = z.string().max(64).optional()

/** `date` is the round's; an archive start also says what day it is for the player. */
export const startInput = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('daily'), date, tz }),
  z.object({ mode: z.literal('archive'), date, today: date, tz }),
  z.object({ mode: z.literal('practice'), today: date, tz }),
  z.object({ mode: z.literal('places'), today: date, tz }),
])

/** A places round's total is the browser's own count, so only its range is checked. */
export const finishPlacesInput = z.object({ playId, total: z.int().min(0).max(5000) })

export const dayInput = z.object({ date })

/** The refusals of an archive round; the server throws them and the screen matches them. */
export const NOT_OVER_YET = 'That round is not over everywhere yet'
export const NEEDS_PLUS = 'Older rounds come with Plus'
export const PRACTICE_LIMIT = 'No free practice rounds left today'
export const NO_ROUND = 'There is no round for that day'

export const playInput = z.object({ playId })

/** The refusal for a second hint; the server throws it and the screen matches it. */
export const OUT_OF_HINTS = 'You are out of free hints'

/** `ad: true` asks for an ad token instead of a hint; `date` is then the player's local day. */
export const hintInput = z.object({
  playId,
  idx: z.int().min(0).max(4),
  ad: z.boolean().optional(),
  date: date.optional(),
})

/** What the browser posts to /api/ads/reward when the ad's reward event fires. */
export const rewardInput = z.object({ token: z.string().min(1).max(100) })

/** The refusals of an ad hint; the server throws them and the screen may match them. */
export const ADS_OFF = 'Ads are not on'
export const AD_CAP = 'No ad hints left today'
export const ONE_AD = 'That entry has had its ad'
export const BAD_REWARD = 'That ad reward is not valid'

export const guessInput = z
  .object({
    playId,
    idx: z.int().min(0).max(4),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
  })
  .refine((g) => (g.lat === undefined) === (g.lon === undefined), 'a pin needs both lat and lon')
