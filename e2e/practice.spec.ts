import { expect, test, type Page } from '@playwright/test'

import { dropPin, lockButton } from './pin'

const leftText = (page: Page) => page.getByTestId('practice-left')

test('Brands and athletes plays five entries to a result, and the sheet then has one round fewer', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.globe canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(leftText(page)).toContainText('3')

  await page.getByRole('button', { name: 'Brands and athletes' }).click()
  await expect(page).toHaveURL(/\/practice$/)
  for (let i = 0; i < 5; i++) {
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText(`${i + 1}: playing`)
    await dropPin(page)
    await lockButton(page).click()
    await expect(page.getByTestId('status')).toBeVisible()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  await expect(page.getByTestId('results-total')).toBeVisible()
  // a practice round has no number
  await expect(page.getByText(/#\d+/)).toHaveCount(0)

  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(leftText(page)).toContainText('2')
  await expect(leftText(page)).not.toContainText('3')
})
