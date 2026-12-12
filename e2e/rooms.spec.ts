// Create and join (PRD §3.8), through the screens: a guest is asked to sign in to start a room,
// a signed-in player starts one, and a second browser joins it by its code.
import { expect, test } from '@playwright/test'

import { setRoomsFlag } from './set-rooms-flag'
import { open, sheet, signInByLink } from './sign-in-by-link'

const rooms = (page: import('@playwright/test').Page) =>
  page.getByRole('dialog', { name: 'Play friends' })

test.beforeEach(async ({ browser }, testInfo) => {
  await setRoomsFlag(browser, testInfo)
})

test('a guest who taps Start a room is asked to sign in, and says why', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Play friends' }).click()
  await rooms(page).getByRole('button', { name: 'Start a room' }).click()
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
  await rooms(page).getByRole('button', { name: 'Start a room' }).click()
  const code = await rooms(page).getByTestId('room-code').innerText()
  expect(code).toMatch(/^[A-Z]+-\d\d$/)

  const friend = await browser.newContext({ ...testInfo.project.use })
  try {
    const other = await friend.newPage()
    await open(other)
    await other.getByRole('button', { name: 'Play friends' }).click()
    await rooms(other).getByLabel('Room code').fill(code.toLowerCase())
    await rooms(other).getByLabel('Your nickname').fill('Bea')
    await rooms(other).getByRole('button', { name: 'Join' }).click()
    await expect(rooms(other).getByTestId('room-code')).toHaveText(code)

    // a code no room has is said so, and the sheet stays
    await other.reload()
    await other.getByRole('button', { name: 'Play friends' }).click()
    await rooms(other).getByLabel('Room code').fill('NONE-00')
    await rooms(other).getByLabel('Your nickname').fill('Bea')
    await rooms(other).getByRole('button', { name: 'Join' }).click()
    await expect(rooms(other).getByRole('alert')).toHaveText('There is no room with that code')
  } finally {
    await friend.close()
  }
})
