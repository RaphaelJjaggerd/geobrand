import { expect, test } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'

test('the owner opens Analytics and sees each list', async ({ page, request }, testInfo) => {
  await signInAsOwner(page, request)

  await page.getByRole('link', { name: 'Analytics' }).click()

  await expect(page).toHaveURL(/\/admin\/analytics$/)
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible()
  for (const name of [
    'Coming back',
    'Entries most players get right',
    'Entries most players get wrong',
    'Countries whose entries players know best',
    'Easiest rounds',
    'Hardest rounds',
    'Where players are from',
  ]) {
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await expect(page.getByText('Day 1 return')).toBeVisible()
  await expect(page.getByText('Day 7 return')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('admin-analytics.png'), fullPage: true })
})
