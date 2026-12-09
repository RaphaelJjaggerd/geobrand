import { expect, test } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'

test('the owner filters the entries to tier 1 athletes in Kenya', async ({ page, request }) => {
  await signInAsOwner(page, request)
  await page.getByRole('link', { name: 'Entries' }).click()
  await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible()
  // the seeded list is longer than one page
  await expect(page.getByRole('status')).toContainText('1326 entries')

  await page.getByLabel('Tier').selectOption('1')
  await page.getByLabel('Kind').selectOption('athlete')
  await page.getByLabel('Country').selectOption('Kenya')

  await expect(page.getByRole('status')).toHaveText('1 entry')
  const rows = page.getByRole('rowheader')
  await expect(rows).toHaveText(['Eliud Kipchoge'])
  await expect(page).toHaveURL(/tier=1/)

  // the filters live in the address, so a reload keeps them
  await page.reload()
  await expect(page.getByRole('rowheader')).toHaveText(['Eliud Kipchoge'])
  await expect(page.getByLabel('Country')).toHaveValue('Kenya')
})

test('the owner searches by name and the categories screen lists the order', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entries')
  await page.getByLabel('Search by name').fill('kipchoge')
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByRole('rowheader')).toHaveText(['Eliud Kipchoge'])

  await page.getByRole('link', { name: 'Categories' }).click()
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Rename / }).first()).toBeVisible()
  // the first cannot move up, the last cannot move down
  await expect(page.getByRole('button', { name: /^Move .* up$/ }).first()).toBeDisabled()
  await expect(page.getByRole('button', { name: /^Move .* down$/ }).last()).toBeDisabled()
})
