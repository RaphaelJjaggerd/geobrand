import { createHmac } from 'node:crypto'

import { afterEach, describe, expect, it } from 'vitest'

import { facebookKeys, googleKeys } from '~/features/account/provider-keys'
import { stripeWebhook } from '~/features/billing/webhook.server'
import { paystackWebhook } from '~/features/billing/paystack-webhook.server'
import { logoDevToken } from '~/features/play/logo.server'

import { mail, localMail } from './mail'
import { hasPaystackKey } from './paystack'
import { secret } from './secrets'
import { hasStripeKey } from './stripe'

const NAMES = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'PAYSTACK_SECRET_KEY',
  'PAYSTACK_WEBHOOK_SECRET',
  'RESEND_API_KEY',
  'LOGO_DEV_TOKEN',
  'GOOGLE_CLIENT_SECRET',
  'FACEBOOK_CLIENT_SECRET',
] as const
const before = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]))

afterEach(() => {
  for (const name of NAMES) {
    if (before[name] === undefined) delete process.env[name]
    else process.env[name] = before[name]
  }
})

const empty = (...names: (typeof NAMES)[number][]) => {
  for (const name of names) process.env[name] = ''
}
const request = () => new Request('http://localhost/hook', { method: 'POST', body: '{}' })
const noDb = null as never

describe('an empty secret counts as absent', () => {
  it('in the helper', () => {
    process.env.LOGO_DEV_TOKEN = ''
    expect(secret('LOGO_DEV_TOKEN')).toBeUndefined()
    process.env.LOGO_DEV_TOKEN = 'abc'
    expect(secret('LOGO_DEV_TOKEN')).toBe('abc')
  })

  it('for the Stripe key', () => {
    empty('STRIPE_SECRET_KEY')
    expect(hasStripeKey()).toBe(false)
  })

  it('for the Stripe webhook secret', async () => {
    empty('STRIPE_WEBHOOK_SECRET')
    expect((await stripeWebhook(noDb, request(), new Date())).status).toBe(503)
  })

  it('for the Paystack key', () => {
    empty('PAYSTACK_SECRET_KEY')
    expect(hasPaystackKey()).toBe(false)
  })

  it('for the Paystack webhook secret and key together', async () => {
    empty('PAYSTACK_WEBHOOK_SECRET', 'PAYSTACK_SECRET_KEY')
    expect((await paystackWebhook(noDb, request(), new Date())).status).toBe(503)
  })

  it('for the Paystack key as a signing key: a body signed with an empty key is refused', async () => {
    empty('PAYSTACK_SECRET_KEY')
    process.env.PAYSTACK_WEBHOOK_SECRET = 'whsec'
    const body = '{}'
    const forged = createHmac('sha512', '').update(body).digest('hex')
    const headers = { 'x-paystack-signature': forged }
    const response = await paystackWebhook(
      noDb,
      new Request('http://localhost/hook', { method: 'POST', body, headers }),
      new Date(),
    )
    expect(response.status).toBe(401)
  })

  it('for the Resend key', () => {
    empty('RESEND_API_KEY')
    expect(mail()).toBe(localMail)
  })

  it('for the logo.dev token', () => {
    empty('LOGO_DEV_TOKEN')
    expect(logoDevToken()).toBeUndefined()
  })

  it('for the Google and Facebook client secrets', () => {
    process.env.GOOGLE_CLIENT_ID = 'id'
    process.env.FACEBOOK_CLIENT_ID = 'id'
    empty('GOOGLE_CLIENT_SECRET', 'FACEBOOK_CLIENT_SECRET')
    expect(googleKeys()).toBeNull()
    expect(facebookKeys()).toBeNull()
    delete process.env.GOOGLE_CLIENT_ID
    delete process.env.FACEBOOK_CLIENT_ID
  })
})
