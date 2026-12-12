// The free-limit surfaces (PRD §3.4, §3.7, §3.12): rounds left, the Plus page, and what leads to it.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { signInAsOwner } from './sign-in-as-owner'
import { open } from './sign-in-by-link'

test('the Practice sheet shows the rounds left, and the fourth round opens Plus', async ({
  page,
}) => {
  await open(page)
  await page.getByRole('button', { name: 'Practice' }).click()
  const sheet = page.getByRole('dialog', { name: 'Practice' })
  await expect(sheet.getByTestId('practice-left')).toHaveText('3 free rounds left today.')

  // a places round started by its address uses one, the same as from the sheet
  await sheet.getByRole('button', { name: /^Places/ }).click()
  await expect(page).toHaveURL(/\/places$/)
  await expect(page.getByRole('timer')).toBeVisible()
  await page.goto('/places')
  await expect(page.getByRole('timer')).toBeVisible()
  await page.goto('/places')
  await expect(page.getByRole('timer')).toBeVisible()

  await open(page)
  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(sheet.getByTestId('practice-left')).toHaveText(
    'No free rounds left today. Plus has no limit.',
  )
  await sheet.getByRole('button', { name: /^Places/ }).click()
  await expect(page).toHaveURL(/\/plus$/)
  // Brands and athletes goes there too, not to "Coming soon."
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Practice' }).click()
  await sheet.getByRole('button', { name: /^Brands/ }).click()
  await expect(page).toHaveURL(/\/plus$/)

  // and the fourth, started by its address, goes the same way
  await page.goto('/places')
  await expect(page).toHaveURL(/\/plus$/)
  // so does brands practice
  await page.goto('/practice')
  await expect(page).toHaveURL(/\/plus$/)
})

test('Go Plus opens the Plus page with the prices, and buying as a guest asks for an account', async ({
  page,
}) => {
  await open(page)
  await page.getByRole('button', { name: 'Go Plus' }).click()
  await expect(page).toHaveURL(/\/plus$/)
  await expect(page.getByRole('heading', { name: 'Plus' })).toBeVisible()
  await expect(page.getByTestId('price-monthly')).toHaveText('$2.99')
  await expect(page.getByTestId('price-yearly')).toHaveText('$24')
  await expect(page.getByTestId('price-lifetime')).toHaveText('$50')

  await page.getByRole('button', { name: 'Get Plus' }).click()
  const ask = page.getByRole('dialog', { name: 'Save your progress' })
  await expect(ask).toBeVisible()
  await expect(ask).toContainText('Create an account first, so your Plus is never lost.')
})

test('a Plus price typed on the Settings screen is the price the Plus page shows', async ({
  page,
  request,
}) => {
  const save = async (cents: string) => {
    await page.goto('/admin/settings')
    const field = page.getByLabel('Plus monthly, USD')
    // typing before React takes over is lost, so type until the save holds
    await expect(async () => {
      await field.fill(cents)
      await page.getByRole('button', { name: 'Save settings' }).click()
      await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
    }).toPass()
  }
  // the whole `prices` setting as it stands, put back in `finally`
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  const [row] = await db`select json -> 'prices' as prices from settings where id = 1`
  const prices = (row?.prices ?? null) as Parameters<typeof db.json>[0] | null
  try {
    await signInAsOwner(page, request)
    // Plus in shillings can be priced too, on the Plus plans
    await page.goto('/admin/settings')
    await expect(page.getByLabel('Plus lifetime, KES')).toBeVisible()
    await save('399')
    await page.goto('/plus')
    await expect(page.getByTestId('price-monthly')).toHaveText('$3.99')
    // the other prices went through the same save untouched
    await expect(page.getByTestId('price-yearly')).toHaveText('$24')
    await expect(page.getByTestId('price-lifetime')).toHaveText('$50')
  } finally {
    // the other specs share this database
    if (prices === null) await db`update settings set json = json - 'prices' where id = 1`
    else
      await db`update settings set json = jsonb_set(json, '{prices}', ${db.json(prices)}) where id = 1`
    await db.end()
    // the server keeps what it read for 5 s; saving the restored values clears that, so the
    // next spec does not see $3.99
    await save(String((prices as { monthly?: { USD?: number } } | null)?.monthly?.USD ?? 299))
  }
})

test('the switch on the plans page appears with the Paystack flag, and changes the provider shown, and back', async ({
  page,
  request,
}) => {
  // saving on the Settings screen clears the server's settings cache, so each change is seen at once
  const setFlag = async (on: boolean) => {
    await page.goto('/admin/settings')
    const flag = page.getByLabel('Paystack', { exact: true })
    // typing before React takes over is lost, so click until the save holds
    await expect(async () => {
      await flag.setChecked(on)
      await page.getByRole('button', { name: 'Save settings' }).click()
      await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
    }).toPass()
  }
  await signInAsOwner(page, request)
  try {
    // the flag is off by default: Stripe only, no switch
    await setFlag(false)
    await page.goto('/plus')
    await expect(page.getByText('You pay on Stripe’s secure page.')).toBeVisible()
    await expect(page.getByRole('button', { name: /instead$/ })).toHaveCount(0)

    await setFlag(true)
    await page.goto('/plus')
    // no country is known in this run, so Stripe is the one shown first
    await expect(page.getByText('You pay on Stripe’s secure page.')).toBeVisible()
    await page.getByRole('button', { name: 'Pay with Paystack instead' }).click()
    await expect(page.getByText('You pay on Paystack’s secure page.')).toBeVisible()
    await page.getByRole('button', { name: 'Pay with Stripe instead' }).click()
    await expect(page.getByText('You pay on Stripe’s secure page.')).toBeVisible()
  } finally {
    await setFlag(false)
  }
})
