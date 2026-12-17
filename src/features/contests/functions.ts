// The contest page's server functions (PRD §3.15): who is asking, then contests.server.ts.
import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'
import { now } from '~/shared/platform/clock'
import { ipCountry } from '~/shared/platform/ip-country'

import * as contests from './contests.server'
import { codeInput, hintWarningInput } from './inputs'

// the page is public: no session at all reads it as a guest who is in no contest
export const contestPage = createServerFn({ method: 'GET' })
  .validator(codeInput)
  .handler(async ({ data }) =>
    contests.contestPage(db(), await caller().catch(() => null), data.code, now()),
  )

export const runningContests = createServerFn({ method: 'GET' }).handler(async () =>
  contests.runningContests(db(), now()),
)

export const joinContest = createServerFn({ method: 'POST' })
  .validator(codeInput)
  .handler(async ({ data }) =>
    contests.joinContest(db(), await caller(), data.code, ipCountry(getRequestHeaders())),
  )

// the caller's contests and the open ones where the request comes from
export const myContests = createServerFn({ method: 'GET' }).handler(async () =>
  contests.myContests(db(), await caller(), ipCountry(getRequestHeaders())),
)

// before a hint: the contests in which this entry would then count 0
export const hintWarning = createServerFn({ method: 'POST' })
  .validator(hintWarningInput)
  .handler(async ({ data }) => contests.hintWarning(db(), await caller(), data))
