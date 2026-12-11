import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { fillEntry, iceland, tapPlace } from './entry-form'
import { longAddressGoesToList } from './long-address'
import { signInAsOwner } from './sign-in-as-owner'

// inland Norway, away from the coast
const norway = { lat: 61.0, lon: 9.0 }

// the smoke database persists between runs, so a test removes the entries it made
test.afterEach(async () => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from entries where name like 'E2E Skyr %'`
  } finally {
    await db.end()
  }
})

test('clearing the founding place removes it, and a refusal reads as a sentence', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entry/new')
  await fillEntry(page, `E2E Skyr ${Date.now()}`)
  await page.getByLabel('Country', { exact: true }).fill('Iceland')
  await tapPlace(page, iceland)

  await page.getByRole('button', { name: 'Pick founding place' }).click()
  await page.getByLabel('Founding city').fill('Oslo')
  await tapPlace(page, norway, iceland)
  await expect(page.getByTestId('found')).toContainText('Norway')
  await page.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/entry\/\d+/)
  await expect(page.getByTestId('origin-pin')).not.toContainText('not picked')

  // half a founding place: the alert is a sentence, not the raw list of issues
  await page.getByLabel('Founding city').fill('')
  await page.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('alert')).toContainText('needs a city, a country and a point')
  await expect(page.getByRole('alert')).not.toContainText('"code"')

  // the control that removes the founding place works, city included
  await page.getByLabel('Founding city').fill('Oslo')
  await page.getByRole('button', { name: 'Clear the founding place' }).click()
  await expect(page.getByLabel('Founding city')).toHaveValue('')
  await page.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Founding city')).toHaveValue('')
  await expect(page.getByLabel('Founding country')).toHaveValue('')
  await expect(page.getByTestId('origin-pin')).toContainText('not picked')
})

longAddressGoesToList('/admin/_panel/entry/$id', {
  url: /\/admin\/entries/,
  shows: (page) => page.getByRole('heading', { name: 'Entries' }),
})

test('a bad entry address goes back to the list', async ({ page, request }) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entry/abc')
  await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible()
})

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
  // the seeded list is longer than one page; the e2e tests above remove their own entries
  await expect(page.getByRole('status')).toHaveText('1326 entries')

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

test('an address for an entry that is not there goes back to the list', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  // no such row, and a number too big for the id column
  for (const id of ['99999999', '9999999999']) {
    await page.goto(`/admin/entry/${id}`)
    await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible()
  }
})

test('a filter value the list does not know is ignored, and the others still apply', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entries?tier=7&status=gone&page=0&search=kipchoge')
  await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible()
  await expect(page.getByRole('rowheader')).toHaveText(['Eliud Kipchoge'])
})

test('a search with a null byte in it is ignored on the entries list', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entries?search=%00')
  await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible()
  await expect(page.getByLabel('Search by name')).toHaveValue('')
})

test('the entries list names the category as the filter does', async ({ page, request }) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/entries?search=kipchoge')
  const category = page
    .getByRole('row', { name: /Eliud Kipchoge/ })
    .getByRole('cell')
    .nth(2)
  const names = await page.getByLabel('Category').locator('option').allTextContents()
  await expect(category).toHaveText(/\S/)
  expect(names).toContain(await category.textContent())
})

test('a refused new category keeps the name that was typed', async ({ page, request }) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/categories')
  const taken = await page.getByLabel('Name', { exact: true }).first().inputValue()
  await page.getByLabel('New category').fill(taken)
  await page.getByRole('button', { name: 'Add category' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('New category')).toHaveValue(taken)
})
