// Clear test data in the running app (card 11.0f): the owner types CLEAR, and Players and
// Analytics hold nothing but the admin. It empties the smoke database of accounts and plays,
// which every other spec makes for itself.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { makeAccount } from './make-account'
import { setPreview } from './set-preview'
import { signInAsOwner } from './sign-in-as-owner'

test('the owner clears the test data after typing CLEAR', async ({
  page,
  playwright,
  baseURL,
  request,
}, testInfo) => {
  // the smoke database keeps every account the other specs ever made: the first clear is slow
  test.setTimeout(120_000)
  const email = `clear-${testInfo.project.name}-${Date.now()}@example.com`
  const player = await playwright.request.newContext({ baseURL })
  await makeAccount(player, email, new URL(baseURL!).origin)
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`insert into plays (user_id, mode, started_at, client_date)
      select id, 'daily', now(), current_date from "user" where email = ${email}`
    await setPreview(request, true)
    await signInAsOwner(page, request)
    await page.getByRole('link', { name: 'Settings' }).click()

    const start = page.getByRole('button', { name: 'Clear test data' })
    const word = page.getByLabel('Type CLEAR to confirm')
    const confirm = page.getByRole('button', { name: 'Delete test data' })
    // a press before React takes over is lost, so click until the button answers
    await expect(async () => {
      await start.click()
      await expect(word).toBeVisible({ timeout: 1000 })
    }).toPass()

    await word.fill('clear')
    await expect(confirm).toBeDisabled()
    await word.fill('CLEAR')
    await page.screenshot({
      path: `Logs/screens/${testInfo.project.name}-admin-clear.png`,
      fullPage: true,
    })
    await confirm.click()
    await expect(page.getByText(/^Cleared [\d,]+ accounts? and [\d,]+ plays?\.$/)).toBeVisible({
      timeout: 60_000,
    })

    await page.getByRole('link', { name: 'Players' }).click()
    await expect(page.getByRole('status')).toHaveText('1 player')
    await expect(page.getByRole('link', { name: 'owner@example.com' })).toBeVisible()

    await page.getByRole('link', { name: 'Analytics' }).click()
    for (const name of ['Players', 'Plays', 'New players']) {
      const figure = page.locator('dl > div').filter({
        has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }),
      })
      await expect(figure.locator('dd').first()).toHaveText('0')
    }
  } finally {
    await setPreview(request, false)
    await db.end()
    await player.dispose()
  }
})
