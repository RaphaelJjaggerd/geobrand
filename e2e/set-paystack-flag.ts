import { expect, type Page } from '@playwright/test'

/**
 * Turns the Paystack flag on or off through the Settings screen, as the owner. Saving clears the
 * settings cache of the server it is saved on, so that server sees the change at once.
 */
export async function setPaystackFlag(page: Page, on: boolean) {
  await page.goto('/admin/settings')
  const flag = page.getByLabel('Paystack', { exact: true })
  // typing before React takes over is lost, so click until the save holds
  await expect(async () => {
    await flag.setChecked(on)
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
  }).toPass()
}
