// Lets the end-to-end run put the preview on or off and set the Round 1 date (PRD §3.15), since
// Admin offers no way back into the preview. Test mode only.
import { createServerOnlyFn } from '@tanstack/react-start'
import { sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '~/shared/db/client'
import { clearSettingsCache } from '~/shared/db/settings'

const input = z.object({ on: z.boolean(), round1Date: z.iso.date().optional() })

export const setTestPreview = createServerOnlyFn(async (request: Request) => {
  if (process.env.TEST_MODE !== '1') return new Response(null, { status: 404 })
  const body = input.safeParse(await request.json().catch(() => null))
  if (!body.success) return new Response(null, { status: 400 })
  const { on, round1Date } = body.data
  await db().transaction(async (tx) => {
    await tx.execute(
      sql`update settings set json = jsonb_set(json, '{preview}', ${String(on)}::jsonb) where id = 1`,
    )
    if (round1Date) {
      await tx.execute(
        sql`update settings set json = jsonb_set(json, '{round1Date}', to_jsonb(${round1Date}::text)) where id = 1`,
      )
      await tx.execute(sql`update rounds set number = (date - ${round1Date}::date) + 1`)
    }
  })
  clearSettingsCache()
  return new Response(null, { status: 204 })
})
