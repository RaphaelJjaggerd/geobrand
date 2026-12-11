// Who may be ranked or compared against (PRD §3.6). Server only.
import { eq, isNull, lte, or } from 'drizzle-orm'

import { user } from './schema'

/**
 * For a query joined to `user`: not banned, or the ban has run out. Also true where a
 * left join found no user, as for the plays of a deleted account.
 */
export const notBanned = (now: Date) =>
  or(isNull(user.banned), eq(user.banned, false), lte(user.banExpires, now))
