// Stripe checkout (PRD §3.7), with Stripe stubbed: no key, so the checkout is the stub, and
// the webhook is signed with the test secret the config sets.
import { createHmac } from 'node:crypto'

import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { addDays } from '../src/core/dates'
import { signInAsOwner } from './sign-in-as-owner'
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

test('a price typed on the Settings screen is the amount the next checkout asks for', async ({
  page,
  request,
}) => {
  const [row] = await db`select json -> 'prices' as prices from settings where id = 1`
  const original = row?.prices as { monthly?: { USD?: number } } | null | undefined
  const prices = (row?.prices ?? null) as Parameters<typeof db.json>[0] | null
  // typing before React takes over is lost, so type until the save holds
  const save = async (cents: string) => {
    await page.goto('/admin/settings')
    await expect(async () => {
      await page.getByLabel('Plus monthly, USD').fill(cents)
      await page.getByRole('button', { name: 'Save settings' }).click()
      await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
    }).toPass()
  }
  try {
    await signInAsOwner(page, request)
    await save('399')

    await page.goto('/plus')
    await page.getByRole('button', { name: 'Monthly' }).click()
    await page.getByRole('button', { name: 'Get Plus' }).click()
    await expect(page).toHaveURL(/checkout=stub&plan=monthly&amount=399$/)
  } finally {
    // saved through the screen, which also clears the server's cached settings
    await save(String(original?.monthly?.USD ?? 299))
    if (prices === null) await db`update settings set json = json - 'prices' where id = 1`
    else
      await db`update settings set json = jsonb_set(json, '{prices}', ${db.json(prices)}) where id = 1`
  }
})

test('a checkout completed through a signed webhook unlocks the archive', async ({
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

  const body = JSON.stringify({
    id: `evt_${session.user.id}`,
    type: 'checkout.session.completed',
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: `cs_${session.user.id}`,
        payment_status: 'paid',
        amount_total: 5000,
        currency: 'usd',
        payment_intent: `pi_${session.user.id}`,
        metadata: { userId: session.user.id, plan: 'lifetime' },
      },
    },
  })
  const t = Math.floor(Date.now() / 1000)
  const v1 = createHmac('sha256', 'whsec_smoke_only').update(`${t}.${body}`).digest('hex')
  const post = (signature: string) =>
    request.post('/api/stripe/webhook', { data: body, headers: { 'stripe-signature': signature } })

  expect((await post(`t=${t},v1=${'0'.repeat(64)}`)).status()).toBe(400)
  await page.reload()
  await expect(row()).toContainText('Plus')

  expect((await post(`t=${t},v1=${v1}`)).status()).toBe(200)
  // a replay is accepted and changes nothing
  expect((await post(`t=${t},v1=${v1}`)).status()).toBe(200)
  await page.reload()
  await expect(row()).toContainText('Play')
  await db`delete from payments where provider_ref = ${`pi_${session.user.id}`}`
})
