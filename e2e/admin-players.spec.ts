import { expect, test, type APIRequestContext } from '@playwright/test'

import { longAddressGoesToList } from './long-address'
import { signInAsOwner } from './sign-in-as-owner'

/** Makes an account by signing in by magic link, apart from the page's own session. */
async function makeAccount(request: APIRequestContext, email: string, origin: string) {
  const asked = await request.post('/api/auth/sign-in/magic-link', {
    data: { email, callbackURL: '/' },
    headers: { origin },
  })
  expect(asked.status()).toBe(200)
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  await request.get(text.match(/https?:\/\/\S+/)![0])
}

test('the owner finds a player, bans, unbans and deletes them', async ({
  page,
  playwright,
  baseURL,
}, testInfo) => {
  // the phone and web runs share a database
  const name = `players-${testInfo.project.name}-${Date.now()}`
  const email = `${name}@example.com`
  const player = await playwright.request.newContext({ baseURL })
  await makeAccount(player, email, new URL(baseURL!).origin)
  const owner = await playwright.request.newContext({ baseURL })
  await signInAsOwner(page, owner)

  await page.getByRole('link', { name: 'Players' }).click()
  await page.getByLabel('Search by email or nickname').fill(name)
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByRole('status')).toHaveText('1 player')
  await page.getByRole('link', { name: email }).click()

  await expect(page.getByRole('heading', { name: email })).toBeVisible()
  await expect(page.getByText('No plays yet.')).toBeVisible()
  await expect(page.getByText('No reports.')).toBeVisible()

  await page.getByRole('button', { name: 'Ban', exact: true }).click()
  await expect(page.getByText('Banned', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('admin-player.png'), fullPage: true })
  await page.getByRole('button', { name: 'Unban' }).click()
  await expect(page.getByRole('button', { name: 'Ban', exact: true })).toBeVisible()
  await expect(page.getByText('Banned', { exact: true })).toHaveCount(0)

  // deleting takes a second press
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete for good' }).click()
  await expect(page).toHaveURL(/\/admin\/players/)
  await page.getByLabel('Search by email or nickname').fill(name)
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByRole('status')).toHaveText('0 players')

  await player.dispose()
  await owner.dispose()
})

test('a search with a null byte in it is ignored on the players list', async ({
  page,
  playwright,
  baseURL,
}) => {
  const owner = await playwright.request.newContext({ baseURL })
  await signInAsOwner(page, owner)

  await page.goto('/admin/players?search=%00')

  await expect(page.getByLabel('Search by email or nickname')).toHaveValue('')
  await owner.dispose()
})

// ids typed into the address bar that name no player (docs/STANDARDS.md: back to the list)
longAddressGoesToList('/admin/_panel/player/$id', {
  url: /\/admin\/players/,
  shows: (page) => page.getByLabel('Search by email or nickname'),
})

test('a player address with a null byte in it goes back to the list', async ({
  page,
  playwright,
  baseURL,
}) => {
  const owner = await playwright.request.newContext({ baseURL })
  await signInAsOwner(page, owner)

  await page.goto('/admin/player/%00')

  await expect(page).toHaveURL(/\/admin\/players/)
  await expect(page.getByLabel('Search by email or nickname')).toBeVisible()
  await owner.dispose()
})
