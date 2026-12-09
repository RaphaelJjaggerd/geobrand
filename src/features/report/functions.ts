// The report server function (PRD §3.5): who is asking, then report.server.ts.
import { createServerFn } from '@tanstack/react-start'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import { reportInput } from './inputs'
import * as report from './report.server'

export const reportAnswer = createServerFn({ method: 'POST' })
  .validator(reportInput)
  .handler(async ({ data }) => report.reportAnswer(db(), await caller(), data))
