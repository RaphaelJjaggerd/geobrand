// Paystack checkout (PRD §3.7), with Paystack stubbed: no key, so the calls are the stub, and
// the webhook is signed with the test secret the config sets.
import { createHmac } from 'node:crypto'

import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { addDays } from '../src/core/dates'
import { open } from './sign-in-by-link'

test.use({ timezoneId: 'UTC' })

const today = new Date().toISOString().slice(0, 10)
const old = addDays(today, -8)
const db = postgres(process.env.DATABASE_URL!, { max: 1 })
const made: number[] = []

test.afterAll(async () => {
  if (made.length) await db`delete from rounds where id in ${db(made)}`
  await db.end()
})

test('a payment completed through a signed webhook unlocks the archive', async ({
  page,
  request,
}) => {
  const rounds = await db`select id from rounds where date = ${old}`
  if (!rounds.length) {
    await expect(async () => {
      const [now] = await db`select 1 from rounds where date = ${today}`
      expect(now).toBeDefined()
    }).toPass({ timeout: 15_000 })
    const added = await db`
      insert into rounds (date, number, entry_ids, source)
      select ${old}, number - 8, entry_ids, 'auto' from rounds where date = ${today}
      on conflict (date) do nothing
      returning id`
    made.push(...added.map((round) => round.id))
  }
  const [found] = await db`select number from rounds where date = ${old}`
  const number = found!.number as number

  await open(page)
  const session = (await (await page.request.get('/api/auth/get-session')).json()) as {
    user: { id: string }
  }
  await page.goto('/archive')
  const row = () =>
    page
      .getByRole('list', { name: 'Past rounds' })
      .getByRole('button', { name: new RegExp(`^Round ${number}\\b`) })
  await expect(row()).toContainText('Plus')

  const reference = `ref_${session.user.id}`
  const body = JSON.stringify({
    event: 'charge.success',
    data: {
      status: 'success',
      reference,
      amount: 650_000,
      currency: 'KES',
      customer: { customer_code: 'CUS_smoke' },
      metadata: { userId: session.user.id, plan: 'lifetime' },
    },
  })
  const sign = (secret: string) => createHmac('sha512', secret).update(body).digest('hex')
  const post = (signature: string) =>
    request.post('/api/paystack/webhook', {
      data: body,
      headers: { 'x-paystack-signature': signature },
    })

  expect((await post(sign('not_the_secret'))).status()).toBe(400)
  await page.reload()
  await expect(row()).toContainText('Plus')

  expect((await post(sign('paystack_smoke_only'))).status()).toBe(200)
  // a replay is accepted and changes nothing
  expect((await post(sign('paystack_smoke_only'))).status()).toBe(200)
  await page.reload()
  await expect(row()).toContainText('Play')
  await db`delete from payments where provider_ref = ${reference}`
})
