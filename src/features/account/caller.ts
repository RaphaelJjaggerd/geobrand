// Who is asking, for every server function (PRD §3.5). Server only.
import { createServerOnlyFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'

import { now } from '~/shared/platform/clock'

import { auth } from './auth'

/** The signed-in user (a guest counts) and the time. Throws when there is no session. */
export const caller = createServerOnlyFn(async () => {
  const session = await auth().api.getSession({ headers: getRequestHeaders() })
  if (!session) throw new Error('Not signed in')
  return { userId: session.user.id, role: session.user.role ?? 'user', now: now() }
})
