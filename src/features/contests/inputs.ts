// What the browser may send to the contest functions, and the refusals the screen shows.
import { z } from 'zod'

export const codeInput = z.object({ code: z.string().trim().min(1).max(20) })

export const CONTEST_NOT_FOUND = 'There is no challenge with that code'
export const CONTEST_ENDED = 'This challenge has ended'
export const CONTEST_NOT_OPEN = 'Challenges open at launch'
export const JOIN_NEEDS_ACCOUNT = 'Joining a challenge needs an account'
export const JOIN_BANNED = 'This account cannot join challenges'
export const JOIN_NEEDS_VERIFIED = 'Verify your email to join a challenge'
export const JOIN_WRONG_COUNTRY = 'This challenge is open to players in'

export const hintWarningInput = z.object({
  playId: z.number().int().positive(),
  idx: z.number().int().min(0).max(4),
})
