// Lets the end-to-end run move the server's clock (PRD §6). Test mode only.
import { createServerOnlyFn } from '@tanstack/react-start'
import { z } from 'zod'

import { setClockOffset } from '~/shared/platform/clock'

const input = z.object({ offsetMs: z.int() })

export const setTestClock = createServerOnlyFn(async (request: Request) => {
  if (process.env.TEST_MODE !== '1') return new Response(null, { status: 404 })
  const body = input.safeParse(await request.json().catch(() => null))
  if (!body.success) return new Response(null, { status: 400 })
  setClockOffset(body.data.offsetMs)
  return new Response(null, { status: 204 })
})
