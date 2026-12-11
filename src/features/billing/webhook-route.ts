// The webhook route's handler: the database and the real time (a signature is checked
// against it), then webhook.server.ts.
import { createServerOnlyFn } from '@tanstack/react-start'

import { db } from '~/shared/db/client'

import { stripeWebhook } from './webhook.server'

export const stripeWebhookResponse = createServerOnlyFn((request: Request) =>
  stripeWebhook(db(), request, new Date()),
)
