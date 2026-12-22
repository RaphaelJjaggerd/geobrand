// Who is on the waitlist (PRD §3.15). Server only.
import { and, eq, isNull, ne, or } from 'drizzle-orm'

import { notBanned } from './not-banned'
import { user } from './schema'

/** A verified email, and not a guest, banned or an admin. */
export const onTheList = (now: Date) =>
  and(
    eq(user.emailVerified, true),
    or(isNull(user.isAnonymous), eq(user.isAnonymous, false)),
    or(isNull(user.role), ne(user.role, 'admin')),
    notBanned(now),
  )
