import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { LEGAL_PAGES } from '~/core/legal'
import { db } from '~/shared/db/client'

import { legalPage } from '~/shared/db/legal'

export const readLegalPage = createServerFn({ method: 'GET' })
  .validator(z.enum(LEGAL_PAGES))
  .handler(async ({ data }) => legalPage(db(), data))
