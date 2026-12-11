// The Plus page's server functions (PRD §3.7): who is asking, then the .server.ts files.
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import { billingPortal as portal, startCheckout as start, STRIPE_PLANS } from './checkout.server'
import * as plus from './plus.server'
import { stripeApi } from '~/shared/platform/stripe'

export const plusPage = createServerFn({ method: 'GET' }).handler(async () =>
  plus.plusPage(db(), await caller()),
)

export const billingPortal = createServerFn({ method: 'POST' }).handler(async () =>
  portal(db(), stripeApi(), {
    ...(await caller()),
    origin: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
  }),
)

export const startCheckout = createServerFn({ method: 'POST' })
  .validator(z.object({ plan: z.enum(STRIPE_PLANS) }))
  .handler(async ({ data }) =>
    start(db(), stripeApi(), {
      ...(await caller()),
      plan: data.plan,
      origin: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
    }),
  )
