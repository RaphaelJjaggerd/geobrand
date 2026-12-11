import { expect, type Page } from '@playwright/test'

export const lockButton = (page: Page) => page.getByRole('button', { name: 'Lock it in' })

// the map arrives after the page; tap until the pin is down
export async function dropPin(page: Page) {
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  await expect(async () => {
    await page.locator('.globe').click()
    await expect(lockButton(page)).toBeEnabled({ timeout: 500 })
  }).toPass()
}
