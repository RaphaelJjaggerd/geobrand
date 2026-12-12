import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test'

import { open, signInByLink } from './sign-in-by-link'

/**
 * A signed-in host who has started a room, and a second browser (a guest, Bea) who has joined it
 * by code, both in the lobby. The caller turns the rooms flag on; `close` shuts the second browser.
 */
export async function roomOfTwo(
  { page, request, browser }: { page: Page; request: APIRequestContext; browser: Browser },
  testInfo: TestInfo,
  email: string,
) {
  await open(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signInByLink(page, request, email)
  await page.getByRole('button', { name: 'Play friends' }).click()
  await page.getByRole('button', { name: 'Start a room' }).click()
  const code = await page.getByTestId('room-code').innerText()

  const context = await browser.newContext({ ...testInfo.project.use })
  const friend = await context.newPage()
  await open(friend)
  await friend.getByRole('button', { name: 'Play friends' }).click()
  await friend.getByLabel('Room code').fill(code)
  await friend.getByLabel('Your nickname').fill('Bea')
  await friend.getByRole('button', { name: 'Join' }).click()
  for (const view of [page, friend])
    await expect(view.getByTestId('players').getByRole('listitem')).toHaveCount(2)
  return { friend, close: () => context.close() }
}
