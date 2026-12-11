// The free-limit surfaces (PRD §3.4, §3.7, §3.12): rounds left, the Plus page, and what leads to it.
import { expect, test } from '@playwright/test'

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

  // and the fourth, started by its address, goes the same way
  await page.goto('/places')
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
