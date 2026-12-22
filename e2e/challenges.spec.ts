// Challenges (10B.2): players and partners read "challenge", never "contest", and the links
// printed before the rename still work. The identifiers in code keep the old name.
import { expect, test } from '@playwright/test'

import { kenyaURL } from '../playwright.config'
import { contestFixture, nairobiDay } from '../tests/setup/contest-fixture'
import { setPreview } from './set-preview'
import { signInAsOwner } from './sign-in-as-owner'
import { words } from './words'

test.use({ baseURL: kenyaURL })

const code = 'E2ECHAL'
const fx = contestFixture(process.env.DATABASE_URL!)

test.beforeEach(async () => {
  await fx.contest({
    code,
    prize: 'A coffee voucher',
    firstDay: nairobiDay(-1),
    lastDay: nairobiDay(30),
    terms: 'Entry is free. Skill decides.',
  })
})
test.afterEach(() => fx.remove())
test.afterAll(() => fx.end())

test('the old contest links move for good to the challenge links', async ({ request }) => {
  const one = await request.get(`/contest/${code}`, { maxRedirects: 0 })
  expect(one.status()).toBe(301)
  expect(one.headers()['location']).toBe(`/challenge/${code}`)
  const list = await request.get('/contests', { maxRedirects: 0 })
  expect(list.status()).toBe(301)
  expect(list.headers()['location']).toBe('/challenges')
})

test('an old contest link lands on the challenge page', async ({ page }) => {
  await page.goto(`/contest/${code}`)
  await expect(page).toHaveURL(new RegExp(`/challenge/${code}$`))
  await expect(page.getByRole('heading', { name: 'Java House' })).toBeVisible()
  await page.goto('/contests')
  await expect(page).toHaveURL(/\/challenges$/)
  await expect(page.getByRole('heading', { name: 'Challenges', exact: true })).toBeVisible()
})

test('the challenge page, the list, the landing page and a missing challenge never say contest', async ({
  page,
}) => {
  await page.goto(`/challenge/${code}`)
  await expect(page.getByRole('heading', { name: 'Java House' })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  await page.goto('/challenge/NOSUCHONE')
  await expect(page.getByRole('heading', { name: 'No challenge here' })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  await page.goto('/challenges')
  await expect(page.getByRole('heading', { name: 'Challenges', exact: true })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  try {
    await setPreview(page.request, true)
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Challenges', exact: true })).toBeVisible()
    expect(await words(page)).not.toMatch(/contest/i)
  } finally {
    await setPreview(page.request, false)
  }
})

test('Today, the Help sheet and the legal pages never say contest', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Challenges' })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)
  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(page.getByRole('dialog', { name: 'How to play' })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)
  for (const [path, heading] of [
    ['/privacy', 'Privacy'],
    ['/terms', 'Terms'],
    ['/refunds', 'Refunds'],
  ] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await words(page), path).not.toMatch(/contest/i)
  }
})

test('the Admin menu and the challenge screens never say contest', async ({ page, request }) => {
  await signInAsOwner(page, request)
  await expect(page.getByRole('link', { name: 'Challenges', exact: true })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  await page.goto('/admin/contests')
  await expect(page.getByRole('heading', { level: 1, name: 'Challenges' })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  await page.getByRole('button', { name: 'New challenge' }).click()
  await expect(page.getByRole('form', { name: 'New challenge' })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  await page.getByRole('button', { name: `Edit ${code}` }).click()
  await expect(page.getByRole('form', { name: `Edit ${code}` })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  await page.getByRole('button', { name: `Results of ${code}` }).click()
  await expect(page.getByRole('region', { name: `Results of ${code}` })).toBeVisible()
  expect(await words(page)).not.toMatch(/contest/i)

  await page.goto('/admin/analytics')
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(await words(page)).not.toMatch(/contest/i)
})
