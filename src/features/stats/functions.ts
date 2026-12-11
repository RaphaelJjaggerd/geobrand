// The stats server function (PRD §3.5): who is asking, then stats.server.ts.
import { createServerFn } from '@tanstack/react-start'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import { statsInput } from './inputs'
import * as stats from './stats.server'

export const myStats = createServerFn({ method: 'POST' })
  .validator(statsInput)
  .handler(async ({ data }) => stats.myStats(db(), await caller(), data))
