// The Paystack routes' handlers: the database and the real time, then
// paystack-webhook.server.ts. The return route sends the player back to the Plus page
// whatever the outcome; a charge not yet confirmed arrives by the webhook.
import { createServerOnlyFn } from '@tanstack/react-start'

import { db } from '~/shared/db/client'
import { paystackApi } from '~/shared/platform/paystack'

import { confirmReturn, paystackWebhook } from './paystack-webhook.server'

export const paystackWebhookResponse = createServerOnlyFn((request: Request) =>
  paystackWebhook(db(), request, new Date()),
)

export const paystackReturnResponse = createServerOnlyFn(async (request: Request) => {
  const url = new URL(request.url)
  const reference = url.searchParams.get('reference') ?? url.searchParams.get('trxref')
  if (reference) {
    try {
      await confirmReturn(db(), paystackApi(), reference, new Date())
    } catch (error) {
      console.error(error)
    }
  }
  return new Response(null, {
    status: 303,
    headers: { location: new URL('/plus', url).toString() },
  })
})
