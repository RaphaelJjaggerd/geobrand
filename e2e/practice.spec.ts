import { expect, test, type Page } from '@playwright/test'

import { dropPin, lockButton } from './pin'
import { open } from './sign-in-by-link'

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

test('a practice result is tagged Practice and its Practice button starts another round', async ({
  page,
}) => {
  await page.goto('/practice')
  for (let i = 0; i < 5; i++) {
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  await expect(page.getByTestId('results-total')).toBeVisible()
  await expect(page.getByText('GeoBrand · Practice')).toBeVisible()

  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('1: playing')
  await expect(page.getByTestId('results-total')).toHaveCount(0)
})

test('the practice share text reads "GeoBrand practice  N/5,000"', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/practice')
  for (let i = 0; i < 5; i++) {
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  const total = (await page.getByTestId('results-total').innerText()).split('/')[0]!.trim()

  await page.getByRole('button', { name: 'Share result' }).click()
  await expect(page.getByRole('button', { name: 'Copied!' })).toBeVisible()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied.split('\n')[0]!.trimEnd()).toBe(`GeoBrand practice  ${total}/5,000`)
})

test('the lime Practice button at the free limit goes to the Plus page', async ({ page }) => {
  // two places rounds started by address use two of the three
  await open(page, '/places')
  await expect(page.getByRole('timer')).toBeVisible()
  await page.goto('/places')
  await expect(page.getByRole('timer')).toBeVisible()
  await page.goto('/practice')
  for (let i = 0; i < 5; i++) {
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  await expect(page.getByTestId('results-total')).toBeVisible()

  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(page).toHaveURL(/\/plus$/)
})

test('Done on a practice result leaves /practice out of the history', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.globe canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Practice' }).click()
  await page.getByRole('button', { name: 'Brands and athletes' }).click()
  for (let i = 0; i < 5; i++) {
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.goBack()
  await expect(page).not.toHaveURL(/\/practice$/)
})
