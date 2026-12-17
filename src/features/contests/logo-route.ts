// The `/api/contest-logo/<contestId>` route's handler (PRD §3.15): public, since the contest
// page and its link are public.
import { createServerOnlyFn } from '@tanstack/react-start'

import { db } from '~/shared/db/client'
import { storage } from '~/shared/platform/storage'

import { serveContestLogo } from './logo.server'

export const contestLogoResponse = createServerOnlyFn(async (contestId: string) => {
  const id = Number(contestId)
  // the upper bound is the column's: a larger number would be a query error, not a miss
  const logo =
    Number.isInteger(id) && id > 0 && id <= 2_147_483_647
      ? await serveContestLogo(db(), storage(), id)
      : null
  if (!logo) return new Response(null, { status: 404 })
  return new Response(Buffer.from(logo.bytes), {
    headers: {
      'content-type': logo.contentType,
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  })
})
