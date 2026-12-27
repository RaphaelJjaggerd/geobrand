// Going live in the running app (PRD §3.15): "Go live now" asks first, and after it a guest plays.
// The smoke database starts with the preview off, so this spec turns it on for itself.
import { expect, test } from '@playwright/test'

import { lockButton } from './pin'
import { setPreview } from './set-preview'
import { signInAsOwner } from './sign-in-as-owner'
import { open } from './sign-in-by-link'

test('Go live now asks to confirm, and after it a guest can play', async ({
  page,
  browser,
  request,
}, testInfo) => {
  await setPreview(request, true)
  const context = await browser.newContext({ ...testInfo.project.use })
  const owner = await context.newPage()
  let round1 = ''
  try {
    await signInAsOwner(owner, context.request)
    await owner.goto('/admin/settings')
    round1 = await owner.getByLabel('Round 1 date').inputValue()
    // the test data box is there in the preview only
    const clearTestData = owner.getByRole('button', { name: 'Clear test data' })
    await expect(clearTestData).toBeVisible()

    await open(page)
    await expect(page.getByTestId('today-card')).toHaveCount(0)

    // typing before React takes over is lost, so click until the button answers
    await expect(async () => {
      await owner.getByRole('button', { name: 'Go live now' }).click()
      await expect(owner.getByText('Take the site live now?')).toBeVisible({ timeout: 1000 })
    }).toPass()
    await owner.getByRole('heading', { name: 'Settings' }).scrollIntoViewIfNeeded()
    await owner.getByText('Go live', { exact: true }).scrollIntoViewIfNeeded()
    await owner.screenshot({ path: `Logs/screens/${testInfo.project.name}-admin-go-live.png` })
    // Cancel changes nothing
    await owner.getByRole('button', { name: 'Cancel' }).click()
    // the button is back before the absence means anything
    await expect(owner.getByRole('button', { name: 'Go live now' })).toBeVisible()
    await expect(owner.getByText('The site is live.')).toHaveCount(0)
    await owner.getByRole('button', { name: 'Go live now' }).click()
    await owner.getByRole('button', { name: 'Yes, go live' }).click()
    await expect(owner.getByText('The site is live.')).toBeVisible()
    // Admin offers no Preview switch any more
    await expect(owner.getByLabel('Preview', { exact: true })).toHaveCount(0)
    await expect(clearTestData).toHaveCount(0)

    await open(page)
    await page.getByRole('button', { name: 'Play today' }).click()
    await expect(lockButton(page)).toBeVisible()
  } finally {
    // the other specs count rounds from the date they started with, with the preview off
    await setPreview(request, false, round1 || undefined)
    await context.close()
  }
})
