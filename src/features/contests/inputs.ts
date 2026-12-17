// What the browser may send to the contest functions, and the refusals the screen shows.
import { z } from 'zod'

export const codeInput = z.object({ code: z.string().trim().min(1).max(20) })

export const CONTEST_NOT_FOUND = 'There is no contest with that code'
export const CONTEST_ENDED = 'This contest has ended'
export const JOIN_NEEDS_ACCOUNT = 'Joining a contest needs an account'
export const JOIN_BANNED = 'This account cannot join contests'
export const JOIN_NEEDS_VERIFIED = 'Verify your email to join a contest'
export const JOIN_WRONG_COUNTRY = 'This contest is open to players in'

export const hintWarningInput = z.object({
  playId: z.number().int().positive(),
  idx: z.number().int().min(0).max(4),
})
