// Create and join (PRD §3.8), through the screens: a guest is asked to sign in to start a room,
// a signed-in player starts one, and a second browser joins it by its code.
import { expect, test } from '@playwright/test'

import { setFlagAsOwner } from './set-flag'
import { open, sheet, signInByLink } from './sign-in-by-link'

test.describe('with rooms on', () => {
  test.beforeEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  })
  // every later spec on the smoke database runs with rooms as they found them
  test.afterEach(async ({ browser }, testInfo) => {
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  })

  test('a guest who taps Start a room is asked to sign in, and says why', async ({ page }) => {
    await open(page)
    await page.getByRole('button', { name: 'Play friends' }).click()
    await page.getByRole('button', { name: 'Start a room' }).click()
    await expect(sheet(page).getByTestId('sign-in-reason')).toHaveText(
      'Hosting a room needs a free account. Friends can join without one.',
    )
  })

  test('a signed-in player starts a room and a second browser joins it by code', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    await open(page)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await signInByLink(page, request, `host-${testInfo.project.name}@example.com`)

    await page.getByRole('button', { name: 'Play friends' }).click()
    await expect(page).toHaveURL(/\/rooms$/)
    await page.getByRole('button', { name: 'Start a room' }).click()
    const code = await page.getByTestId('room-code').innerText()
    expect(code).toMatch(/^[A-Z]+-\d\d$/)

    const friend = await browser.newContext({ ...testInfo.project.use })
    try {
      const other = await friend.newPage()
      await open(other)
      await other.getByRole('button', { name: 'Play friends' }).click()
      await other.getByLabel('Room code').fill(code.toLowerCase())
      await other.getByLabel('Your nickname').fill('Bea')
      await other.getByRole('button', { name: 'Join' }).click()
      await expect(other.getByTestId('room-code')).toHaveText(code)

      // a code no room has is said so, and the view stays
      await other.reload()
      await other.getByLabel('Room code').fill('NONE-00')
      await other.getByLabel('Your nickname').fill('Bea')
      await other.getByRole('button', { name: 'Join' }).click()
      await expect(other.getByRole('alert')).toHaveText('There is no room with that code')
    } finally {
      await friend.close()
    }
  })
})

test('with rooms off, Play friends says they are not open yet', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Play friends' }).click()
  await expect(page.getByText('Rooms are not open yet.')).toBeVisible()
})
