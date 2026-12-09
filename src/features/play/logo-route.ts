// The `/api/logo/<entryId>` route's handler (PRD §3.5, D24): the logo, cached for a day.
import { createServerOnlyFn } from '@tanstack/react-start'

import { db } from '~/shared/db/client'
import { storage } from '~/shared/platform/storage'

import { logoDevToken, serveLogo } from './logo.server'

export const logoResponse = createServerOnlyFn(async (entryId: string) => {
  const id = Number(entryId)
  if (!Number.isInteger(id) || id <= 0) return new Response(null, { status: 404 })
  const logo = await serveLogo(
    db(),
    { storage: storage(), fetch: (url, signal) => fetch(url, { signal }), token: logoDevToken() },
    id,
  )
  if (logo.status !== 200) return new Response(null, { status: 404 })
  return new Response(Buffer.from(logo.bytes), {
    headers: {
      'content-type': logo.contentType,
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
    },
  })
})
