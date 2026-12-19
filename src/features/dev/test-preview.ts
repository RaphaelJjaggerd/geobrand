// Lets the end-to-end run put the preview on or off (PRD §3.15), since Admin offers no way back
// into it. Test mode only.
import { createServerOnlyFn } from '@tanstack/react-start'
import { sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '~/shared/db/client'
import { clearSettingsCache } from '~/shared/db/settings'

const input = z.object({ on: z.boolean() })

export const setTestPreview = createServerOnlyFn(async (request: Request) => {
  if (process.env.TEST_MODE !== '1') return new Response(null, { status: 404 })
  const body = input.safeParse(await request.json().catch(() => null))
  if (!body.success) return new Response(null, { status: 400 })
  await db().execute(
    sql`update settings set json = jsonb_set(json, '{preview}', ${String(body.data.on)}::jsonb) where id = 1`,
  )
  clearSettingsCache()
  return new Response(null, { status: 204 })
})
