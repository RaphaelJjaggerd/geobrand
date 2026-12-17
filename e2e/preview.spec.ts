// Preview mode in the running app (PRD §3.15). The smoke database starts with the preview off;
// this spec turns it on and off again.
import { expect, test } from '@playwright/test'

import { lockButton } from './pin'
import { setFlagAsOwner } from './set-flag'
import { open, signInByLink } from './sign-in-by-link'

test('a guest gets the landing page, and plays after signing up', async ({
  page,
  browser,
  request,
}, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Preview', true)
  try {
    await open(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Preview' })).toBeVisible()
    await expect(page.getByTestId('today-card')).toHaveCount(0)

    // a round asked for by its address sends a guest to the landing page
    await page.goto('/play')
    await expect(page).toHaveURL('/')

    await open(page)
    await page.getByRole('button', { name: 'Sign up or sign in' }).click()
    await signInByLink(page, request, `preview-${testInfo.project.name}-${Date.now()}@example.com`)

    await page.getByRole('button', { name: 'Play today' }).click()
    await expect(lockButton(page)).toBeVisible()
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Preview', false)
  }
})
