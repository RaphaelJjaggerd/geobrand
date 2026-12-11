import { expect, test, type Page } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'

async function saveTimer(page: Page, seconds: number) {
  await page.goto('/admin/settings')
  const field = page.getByLabel('Timer, seconds per entry')
  // typing before React takes over is lost, so type until the value holds
  await expect(async () => {
    await field.fill(String(seconds))
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
  }).toPass()
}

test('How to play states the timer from settings', async ({ page, request }) => {
  await signInAsOwner(page, request)
  await saveTimer(page, 45)
  try {
    await page.goto('/')
    await page.getByRole('button', { name: 'How to play' }).click()
    const sheet = page.getByRole('dialog', { name: 'How to play' })
    await expect(sheet.getByText('one at a time, 45 seconds each.')).toBeVisible()
  } finally {
    // the other specs share this database
    await saveTimer(page, 30)
  }
})
