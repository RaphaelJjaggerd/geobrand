// POST /api/ads/reward (PRD §3.5, OQ12): the browser's reward event, with the one-time token.
import { createServerOnlyFn } from '@tanstack/react-start'

import { auth } from '~/features/account'
import { db } from '~/shared/db/client'
import { now } from '~/shared/platform/clock'

import { BAD_REWARD } from './inputs'
import { grantAdReward } from './plays.server'

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export const adsRewardResponse = createServerOnlyFn(async (request: Request) => {
  const session = await auth().api.getSession({ headers: request.headers })
  if (!session) return reply(401, { error: 'Not signed in' })
  const body: unknown = await request.json().catch(() => null)
  try {
    return reply(200, await grantAdReward(db(), { userId: session.user.id, now: now() }, body))
  } catch (error) {
    // the message is one of the fixed refusals, or a bad body: nothing else leaves the server
    const message = error instanceof Error ? error.message : BAD_REWARD
    return reply(400, { error: message.length < 80 ? message : BAD_REWARD })
  }
})
