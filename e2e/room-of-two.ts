import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test'

import { dropPin, lockButton } from './pin'
import { open, signInByLink } from './sign-in-by-link'

/**
 * A signed-in host who has started a room, and a second browser (a guest, Bea) who has joined it
 * by code, both in the lobby. The caller turns the rooms flag on; `close` shuts the second browser.
 */
export async function roomOfTwo(
  { page, request, browser }: { page: Page; request: APIRequestContext; browser: Browser },
  testInfo: TestInfo,
  email: string,
  // what the host does on the create-room screen before pressing Start a room
  choose?: (host: Page) => Promise<void>,
  // what is set up on the second browser's page before it opens the app
  prepareFriend?: (friend: Page) => Promise<void>,
) {
  await open(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signInByLink(page, request, email)
  await page.getByRole('button', { name: 'Play friends' }).click()
  await choose?.(page)
  await page.getByRole('button', { name: 'Start a room' }).click()
  const code = await page.getByTestId('room-code').innerText()

  const context = await browser.newContext({ ...testInfo.project.use })
  const friend = await context.newPage()
  await prepareFriend?.(friend)
  await open(friend)
  await friend.getByRole('button', { name: 'Play friends' }).click()
  await friend.getByLabel('Room code').fill(code)
  await friend.getByLabel('Your nickname').fill('Bea')
  await friend.getByRole('button', { name: 'Join' }).click()
  for (const view of [page, friend])
    await expect(view.getByTestId('players').getByRole('listitem')).toHaveCount(2)
  return { friend, close: () => context.close() }
}

/** The host starts a game and both pin and lock through all five entries, to the last reveal. */
export async function playRoomGame(host: Page, friend: Page) {
  await host.getByRole('button', { name: 'Start the game' }).click()
  for (let idx = 0; idx < 5; idx++) {
    // a new entry: the last reveal is gone
    if (idx > 0) await expect(host.getByTestId('scoreboard')).toBeHidden()
    await dropPin(host)
    await dropPin(friend, [
      { dx: 50, dy: 0 },
      { dx: -50, dy: 0 },
      { dx: 0, dy: 0 },
    ])
    await lockButton(host).click()
    await lockButton(friend).click()
    await expect(host.getByTestId('scoreboard')).toBeVisible()
    await expect(friend.getByTestId('scoreboard')).toBeVisible()
  }
}
