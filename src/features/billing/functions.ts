// The Plus page's server functions (PRD §3.7): who is asking, then the .server.ts files.
import { createServerFn } from '@tanstack/react-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { z } from 'zod'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'
import { ipCountry } from '~/shared/platform/ip-country'
import { paystackApi } from '~/shared/platform/paystack'
import { stripeApi } from '~/shared/platform/stripe'

import { billingPortal as portal, startCheckout as start, STRIPE_PLANS } from './checkout.server'
import {
  PAYSTACK_CHECKOUT_PLANS,
  PAYSTACK_CURRENCIES,
  startPaystackCheckout as startPaystack,
} from './paystack-checkout.server'
import * as plus from './plus.server'

const origin = () => process.env.BETTER_AUTH_URL ?? 'http://localhost:3000'

export const plusPage = createServerFn({ method: 'GET' }).handler(async () =>
  plus.plusPage(db(), await caller(), ipCountry(getRequestHeaders())),
)

export const billingPortal = createServerFn({ method: 'POST' }).handler(async () =>
  portal(
    db(),
    { stripe: stripeApi(), paystack: paystackApi() },
    { ...(await caller()), origin: origin() },
  ),
)

export const startCheckout = createServerFn({ method: 'POST' })
  .validator(z.object({ plan: z.enum(STRIPE_PLANS) }))
  .handler(async ({ data }) =>
    start(db(), stripeApi(), { ...(await caller()), plan: data.plan, origin: origin() }),
  )

export const startPaystackCheckout = createServerFn({ method: 'POST' })
  .validator(
    z.object({ plan: z.enum(PAYSTACK_CHECKOUT_PLANS), currency: z.enum(PAYSTACK_CURRENCIES) }),
  )
  .handler(async ({ data }) =>
    startPaystack(db(), paystackApi(), { ...(await caller()), ...data, origin: origin() }),
  )
