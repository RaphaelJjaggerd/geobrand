import { expect, test, type Page } from '@playwright/test'

import type {} from '../src/features/admin/EntryEditor' // the window.__picker test hook
import { signInAsOwner } from './sign-in-as-owner'

// taps the picker's map at a place, on the flat map where Iceland is in view
async function tapPlace(page: Page, place: { lat: number; lon: number }) {
  await page.waitForFunction(() => window.__picker !== undefined)
  await page.evaluate(() => window.__picker!.setMode('flat'))
  await page.locator('.globe').scrollIntoViewIfNeeded()
  const [x, y] = (await page.evaluate((p) => window.__picker!.locate(p.lat, p.lon), place))!
  await page.mouse.click(x, y)
}

async function fillEntry(page: Page, name: string) {
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Label').fill('Dairy')
  await page.getByLabel('Tier').selectOption('3')
  await page.getByLabel('Year').fill('1990')
  await page.getByLabel('City', { exact: true }).fill('Selfoss')
}

// inland Iceland, away from the coast
const iceland = { lat: 64.8, lon: -18.8 }

test('the owner creates an entry by picking a map point, and the server refuses the sea', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entries')
  await page.getByRole('link', { name: 'New entry' }).click()
  await expect(page.getByRole('heading', { name: 'New entry' })).toBeVisible()
  const name = `E2E Skyr ${Date.now()}`
  await fillEntry(page, name)

  // a point at sea: the tap shows it, and the server refuses the save
  await tapPlace(page, { lat: 0, lon: -30 })
  await expect(page.getByTestId('found')).toContainText('Not on land')
  await page.getByLabel('Country', { exact: true }).fill('Iceland')
  await page.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('alert')).toContainText('not on land')

  // a point in Iceland saves
  await tapPlace(page, iceland)
  await expect(page.getByTestId('found')).toContainText('Iceland')
  await page.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/entry\/\d+/)

  await page.goto(`/admin/entries?search=${encodeURIComponent(name)}`)
  await expect(page.getByRole('rowheader')).toHaveText([name])
  await expect(page.getByRole('cell', { name: 'Selfoss, Iceland' })).toBeVisible()
})

test('the owner filters the entries to tier 1 athletes in Kenya', async ({ page, request }) => {
  await signInAsOwner(page, request)
  await page.getByRole('link', { name: 'Entries' }).click()
  await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible()
  // the seeded list is longer than one page
  await expect(page.getByRole('status')).toContainText(/^\d{4} entries$/)

  await page.getByLabel('Tier').selectOption('1')
  await page.getByLabel('Kind').selectOption('athlete')
  await page.getByLabel('Country').selectOption('Kenya')

  await expect(page.getByRole('status')).toHaveText('1 entry')
  const rows = page.getByRole('rowheader')
  await expect(rows).toHaveText(['Eliud Kipchoge'])
  await expect(page).toHaveURL(/tier=1/)

  // the filters live in the address, so a reload keeps them
  await page.reload()
  await expect(page.getByRole('rowheader')).toHaveText(['Eliud Kipchoge'])
  await expect(page.getByLabel('Country')).toHaveValue('Kenya')
})

test('the owner searches by name and the categories screen lists the order', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entries')
  await page.getByLabel('Search by name').fill('kipchoge')
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByRole('rowheader')).toHaveText(['Eliud Kipchoge'])

  await page.getByRole('link', { name: 'Categories' }).click()
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Rename / }).first()).toBeVisible()
  // the first cannot move up, the last cannot move down
  await expect(page.getByRole('button', { name: /^Move .* up$/ }).first()).toBeDisabled()
  await expect(page.getByRole('button', { name: /^Move .* down$/ }).last()).toBeDisabled()
})
