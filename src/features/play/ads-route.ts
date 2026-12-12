// POST /api/ads/reward (PRD §3.5, OQ12): the browser's reward event, with the one-time token.
import { createServerOnlyFn } from '@tanstack/react-start'
import { z } from 'zod'

import { auth } from '~/features/account'
import { db } from '~/shared/db/client'
import { now } from '~/shared/platform/clock'

import { AD_CAP, BAD_REWARD } from './inputs'
import { grantAdReward } from './plays.server'

const REFUSALS = [BAD_REWARD, AD_CAP]

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export const adsRewardResponse = createServerOnlyFn(async (request: Request) => {
  const session = await auth().api.getSession({ headers: request.headers })
  if (!session) return reply(401, { error: 'Not signed in' })
  const body: unknown = await request.json().catch(() => null)
  try {
    return reply(200, await grantAdReward(db(), { userId: session.user.id, now: now() }, body))
  } catch (error) {
    // only the fixed refusals (and a bad body) leave the server; anything else is a 500
    const message = error instanceof Error ? error.message : ''
    if (REFUSALS.includes(message)) return reply(400, { error: message })
    if (error instanceof z.ZodError) return reply(400, { error: BAD_REWARD })
    throw error
  }
})
