import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { makeAccount } from './make-account'
import { signInAsOwner } from './sign-in-as-owner'

test('the owner grants and revokes Plus by hand, and the Payments log lists a payment', async ({
  page,
  playwright,
  baseURL,
}, testInfo) => {
  // the phone and web runs share a database
  const name = `payments-${testInfo.project.name}-${Date.now()}`
  const email = `${name}@example.com`
  const player = await playwright.request.newContext({ baseURL })
  await makeAccount(player, email, new URL(baseURL!).origin)
  const owner = await playwright.request.newContext({ baseURL })
  await signInAsOwner(page, owner)

  // a payment of this player's, as the webhook would have written it
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await sql`insert into payments (user_id, provider, provider_ref, amount, currency, kind, status)
      select id, 'paystack', ${name}, 29900, 'KES', 'yearly', 'refunded' from "user" where email = ${email}`
  } finally {
    await sql.end()
  }

  await page.getByRole('link', { name: 'Payments' }).click()
  await page.getByLabel('Status').selectOption('refunded')
  await page.getByLabel('Provider').selectOption('paystack')
  // both filters stay set: the second change must not drop the first
  await expect(page.getByLabel('Status')).toHaveValue('refunded')
  await expect(page.getByLabel('Provider')).toHaveValue('paystack')
  await expect(page.getByRole('cell', { name: email })).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(email) })).toContainText('299.00 KES')
  await page.getByLabel('Provider').selectOption('stripe')
  await expect(page.getByRole('cell', { name: email })).toHaveCount(0)

  await page.getByRole('link', { name: 'Players' }).click()
  await page.getByLabel('Search by email or nickname').fill(name)
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByRole('link', { name: email }).click()
  await expect(page.getByText('No Plus.')).toBeVisible()

  await page.getByRole('button', { name: 'For life' }).click()
  await expect(page.getByText('lifetime by admin, for life')).toBeVisible()

  await page.getByRole('button', { name: 'Revoke' }).click()
  await expect(page.getByText(/lifetime by admin, until .* \(ended\)/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Revoke' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Audit log' }).click()
  await expect(page.getByText('plus.revoke').first()).toBeVisible()
  await expect(page.getByText('plus.grant').first()).toBeVisible()

  await player.dispose()
  await owner.dispose()
})
