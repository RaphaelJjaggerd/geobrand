// The Plus page's server function (PRD §3.7): who is asking, then plus.server.ts.
import { createServerFn } from '@tanstack/react-start'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import * as plus from './plus.server'

export const plusPage = createServerFn({ method: 'GET' }).handler(async () =>
  plus.plusPage(db(), await caller()),
)
