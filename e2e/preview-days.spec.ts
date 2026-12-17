// A Preview day in the running app (PRD §3.15): the owner puts the Round 1 date ahead, so today's
// round has no number, and puts it back.
import { expect, test, type Page } from '@playwright/test'

import { dropPin, lockButton } from './pin'
import { signInAsOwner } from './sign-in-as-owner'
import { open } from './sign-in-by-link'

/** Saves the Round 1 date on the Settings screen and returns the one it replaced. */
async function setRound1Date(page: Page, date: string) {
  await page.goto('/admin/settings')
  const field = page.getByLabel('Round 1 date')
  const was = await field.inputValue()
  // typing before React takes over is lost, so click until the save holds
  await expect(async () => {
    await field.fill(date)
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
  }).toPass()
  return was
}

test('a day before the Round 1 date reads "Preview" on Today and on the result', async ({
  page,
  browser,
}, testInfo) => {
  const context = await browser.newContext({ ...testInfo.project.use })
  const owner = await context.newPage()
  await signInAsOwner(owner, context.request)
  const nextMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  const was = await setRound1Date(owner, nextMonth)
  try {
    await open(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Preview' })).toBeVisible()

    await page.goto('/play')
    for (let i = 0; i < 5; i++) {
      await expect(page.getByRole('list', { name: 'Progress' })).toContainText(`${i + 1}: playing`)
      await dropPin(page)
      await lockButton(page).click()
      await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
    }
    await expect(page.getByTestId('results-title')).toBeVisible()
    await expect(page.getByText('GeoBrand Preview', { exact: true })).toBeVisible()
    await expect(page.getByText(/#-?\d+/)).toHaveCount(0)
    await page.screenshot({ path: `Logs/screens/${testInfo.project.name}-results-preview.png` })
  } finally {
    await setRound1Date(owner, was)
    await context.close()
  }
})
