// The play server functions (PRD §3.5): who is asking, then plays.server.ts.
import { createServerFn, createServerOnlyFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'

import { auth } from '~/features/account'
import { db } from '~/shared/db/client'
import type { Geo } from '~/shared/geo/engine/geo'
import { loadGeo } from '~/shared/geo/engine/load-file'
import { now } from '~/shared/platform/clock'
import { ipCountry } from '~/shared/platform/ip-country'

import { dayInput, guessInput, hintInput, playInput, reportInput, startInput } from './inputs'
import * as plays from './plays.server'

const caller = createServerOnlyFn(async () => {
  const session = await auth().api.getSession({ headers: getRequestHeaders() })
  if (!session) throw new Error('Not signed in')
  return { userId: session.user.id, now: now() }
})

let geo: Geo | undefined
const map = createServerOnlyFn(() => (geo ??= loadGeo()))

export const startRound = createServerFn({ method: 'POST' })
  .validator(startInput)
  .handler(async ({ data }) =>
    plays.startRound(
      db(),
      { ...(await caller()), ipCountry: ipCountry(getRequestHeaders()) },
      data,
    ),
  )

export const nextEntry = createServerFn({ method: 'POST' })
  .validator(playInput)
  .handler(async ({ data }) => plays.nextEntry(db(), await caller(), data))

export const guess = createServerFn({ method: 'POST' })
  .validator(guessInput)
  .handler(async ({ data }) => plays.guess(db(), { ...(await caller()), map: map() }, data))

export const hint = createServerFn({ method: 'POST' })
  .validator(hintInput)
  .handler(async ({ data }) => plays.hint(db(), await caller(), data))

export const playResult = createServerFn({ method: 'POST' })
  .validator(playInput)
  .handler(async ({ data }) => plays.playResult(db(), { ...(await caller()), map: map() }, data))

export const todayStatus = createServerFn({ method: 'POST' })
  .validator(dayInput)
  .handler(async ({ data }) => plays.todayStatus(db(), await caller(), data))

export const reportAnswer = createServerFn({ method: 'POST' })
  .validator(reportInput)
  .handler(async ({ data }) => plays.reportAnswer(db(), await caller(), data))
