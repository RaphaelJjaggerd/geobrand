import { expect, test } from '@playwright/test'

import { liveURL } from '../playwright.config'

test('a guest pins entry 1 and sees its points', async ({ page }) => {
  await page.goto('/play')
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()

  const lock = page.getByRole('button', { name: 'Lock it in' })
  await expect(lock).toBeDisabled()
  const globe = page.locator('.globe')
  // the map arrives after the page; tap until the pin is down
  await expect(async () => {
    await globe.click()
    await expect(lock).toBeEnabled({ timeout: 500 })
  }).toPass()
  await lock.click()

  await expect(page.getByTestId('points')).toHaveText(/^[\d,]+ points$/)
})

test('the test clock moves only in test mode', async ({ request }) => {
  const inTestMode = await request.post('/api/test/clock', { data: { offsetMs: 0 } })
  const live = await request.post(`${liveURL}/api/test/clock`, { data: { offsetMs: 0 } })

  expect(inTestMode.status()).toBe(204)
  expect(live.status()).toBe(404)
})
