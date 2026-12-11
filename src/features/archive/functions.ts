// The archive server function (PRD §3.5): who is asking, then archive.server.ts.
import { createServerFn } from '@tanstack/react-start'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import * as archive from './archive.server'
import { archiveInput } from './inputs'

export const listArchive = createServerFn({ method: 'POST' })
  .validator(archiveInput)
  .handler(async ({ data }) => archive.listArchive(db(), await caller(), data))
