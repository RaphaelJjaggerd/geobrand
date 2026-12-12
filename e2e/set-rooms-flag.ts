import { expect, type Browser, type TestInfo } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'

/**
 * Turns the Rooms flag on through the Settings screen, as the owner, in a browser of its own so
 * the page under test keeps its guest session. Saving clears the settings cache of the server
 * it is saved on, so that server sees the change at once.
 */
export async function setRoomsFlag(browser: Browser, testInfo: TestInfo, on = true) {
  const context = await browser.newContext({ ...testInfo.project.use })
  try {
    const page = await context.newPage()
    await signInAsOwner(page, context.request)
    await page.goto('/admin/settings')
    const flag = page.getByLabel('Rooms', { exact: true })
    // typing before React takes over is lost, so click until the save holds
    await expect(async () => {
      await flag.setChecked(on)
      await page.getByRole('button', { name: 'Save settings' }).click()
      await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
    }).toPass()
  } finally {
    await context.close()
  }
}
