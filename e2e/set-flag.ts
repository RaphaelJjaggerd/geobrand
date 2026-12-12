import { expect, type Browser, type Page, type TestInfo } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'

/**
 * Turns a feature flag on or off through the Settings screen, on a page that is already signed in
 * as the owner. Saving clears the settings cache of the server it is saved on, so that server
 * sees the change at once.
 */
export async function setFlag(page: Page, label: string, on: boolean) {
  await page.goto('/admin/settings')
  const flag = page.getByLabel(label, { exact: true })
  // typing before React takes over is lost, so click until the save holds
  await expect(async () => {
    await flag.setChecked(on)
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
  }).toPass()
}

/** The same, as the owner in a browser of its own, so the page under test keeps its session. */
export async function setFlagAsOwner(
  browser: Browser,
  testInfo: TestInfo,
  label: string,
  on: boolean,
) {
  const context = await browser.newContext({ ...testInfo.project.use })
  try {
    const page = await context.newPage()
    await signInAsOwner(page, context.request)
    await setFlag(page, label, on)
  } finally {
    await context.close()
  }
}
