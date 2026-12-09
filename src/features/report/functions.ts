// The report server function (PRD §3.5): who is asking, then report.server.ts.
import { createServerFn, createServerOnlyFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'

import { auth } from '~/features/account'
import { db } from '~/shared/db/client'
import { now } from '~/shared/platform/clock'

import { reportInput } from './inputs'
import * as report from './report.server'

const caller = createServerOnlyFn(async () => {
  const session = await auth().api.getSession({ headers: getRequestHeaders() })
  if (!session) throw new Error('Not signed in')
  return { userId: session.user.id, now: now() }
})

export const reportAnswer = createServerFn({ method: 'POST' })
  .validator(reportInput)
  .handler(async ({ data }) => report.reportAnswer(db(), await caller(), data))
