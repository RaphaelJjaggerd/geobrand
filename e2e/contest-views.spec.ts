// The player's views of contests (PRD §3.15), end to end, as a member in Kenya: the warning before
// a hint that counts 0, the place on the daily result, and the Contests page.
import { expect, test } from '@playwright/test'

import { kenyaURL } from '../playwright.config'
import { longDate } from '../src/core/dates'
import { dropPin, lockButton } from './pin'
import { contestFixture, nairobiDay } from '../tests/setup/contest-fixture'
import { sheet, signInByLink } from './sign-in-by-link'
import { words } from './words'

// the browser's day is the contest country's day, so the round played is the one the board reads
test.use({ baseURL: kenyaURL, timezoneId: 'Africa/Nairobi' })

const email = 'challenge-views@example.com'

const fx = contestFixture(process.env.DATABASE_URL!)
let view: number

test.beforeEach(async () => {
  await fx.signUpEmail(email)
  for (const [code, name] of [
    ['E2EVIEW', 'E2E View'],
    ['E2EOPEN', 'E2E Open'],
  ] as const) {
    const id = await fx.contest({
      code,
      partnerName: name,
      prize: 'A voucher',
      firstDay: nairobiDay(-1),
      lastDay: nairobiDay(30),
      winnersPerDay: 1,
    })
    if (code === 'E2EVIEW') view = id
  }
})

test.afterEach(() => fx.remove())
test.afterAll(() => fx.end())

test('a member is warned before a hint that counts 0, sees their place, and finds it on the Challenges page', async ({
  page,
  request,
}) => {
  await page.goto('/stats')
  await page.getByRole('button', { name: 'Sign in to keep a streak' }).click()
  await signInByLink(page, request, email, { globe: false })
  await fx.join(view, (await fx.userIdOf(email))!, { at: new Date(Date.now() - 2 * 86_400_000) })

  const hint = page.getByRole('button', { name: 'Hint', exact: true })
  await page.goto('/play')
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  // the free hint counts, so there is nothing to warn about
  await hint.click()
  await expect(page.getByTestId('hint')).toBeVisible()
  await dropPin(page)
  await lockButton(page).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')

  // the second hint would count 0 in the contest: told first, and Not now takes no hint
  await hint.click()
  const warning = page.getByRole('dialog', { name: 'This hint counts 0' })
  await expect(warning.getByTestId('hint-warning')).toHaveText(
    "This entry won't count in E2E View.",
  )
  await warning.getByRole('button', { name: 'Not now' }).click()
  await expect(warning).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Out of free hints' })).toBeHidden()
  // Take the hint goes on to the hint itself, which a free player has spent
  await hint.click()
  await warning.getByRole('button', { name: 'Take the hint' }).click()
  await expect(page.getByRole('dialog', { name: 'Out of free hints' })).toBeVisible()
  await page
    .getByRole('dialog', { name: 'Out of free hints' })
    .getByRole('button', { name: 'Not now' })
    .click()

  for (let i = 1; i < 5; i++) {
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  await expect(page.getByTestId('results-contest')).toHaveText('E2E View challenge: place 1')
  expect(await words(page)).not.toMatch(/contest/i)

  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Challenges' }).click()
  await expect(page.getByRole('heading', { name: 'Challenges', exact: true })).toBeVisible()
  const mine = page.getByRole('heading', { name: 'E2E View' })
  await expect(mine).toBeVisible()
  await expect(page.getByText(/your place: 1/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'E2E Open' })).toBeVisible()
  // both cards, the joined one and the open one: its end date and the day of its board
  for (const name of ['E2E View', 'E2E Open']) {
    const card = page.getByRole('heading', { name }).locator('..')
    await expect(card).toContainText(`until ${longDate(nairobiDay(30))}`)
    await expect(card).toContainText(`Today's board · ${longDate(nairobiDay(0))}`)
  }
  expect(await words(page)).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  expect(await words(page)).not.toMatch(/contest/i)
  await expect(sheet(page)).toBeHidden()
})
