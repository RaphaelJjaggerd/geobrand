// A winner's prize (PRD §3.15), end to end: the winner reads the voucher and the claim window on
// the contest page, and a member who did not win does not.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { kenyaURL } from '../playwright.config'
import { contestFixture, nairobiDay } from '../tests/setup/contest-fixture'
import { signInByLink } from './sign-in-by-link'

test.use({ baseURL: kenyaURL, timezoneId: 'Africa/Nairobi' })

const winner = 'contest-prize-win@example.com'
const other = 'contest-prize-other@example.com'

const fx = contestFixture(process.env.DATABASE_URL!)

test.afterEach(() => fx.remove())
test.afterAll(() => fx.end())

async function seed(winnerEmail: string) {
  const contest = await fx.contest({
    code: 'E2EPRIZE',
    partnerName: 'E2E Prize',
    prize: 'A voucher',
    firstDay: nairobiDay(-3),
    lastDay: nairobiDay(30),
    winnersPerDay: 1,
    claimDays: 21,
  })
  const at = new Date(Date.now() - 4 * 86_400_000)
  // whoever has signed in by now is a member
  for (const email of [winner, other]) {
    const id = await fx.userIdOf(email)
    if (id) await fx.join(contest, id, { at })
  }
  await fx.settle(contest, nairobiDay(-1), [
    { userId: (await fx.userIdOf(winnerEmail))!, total: 1200, prize: 'Voucher PRIZE-4471' },
  ])
}

async function signIn(page: Page, request: APIRequestContext, email: string) {
  await fx.signUpEmail(email)
  await page.goto('/stats')
  await page.getByRole('button', { name: 'Sign in to keep a streak' }).click()
  await signInByLink(page, request, email, { globe: false })
}

test('the winner sees the voucher and the claim window; another member does not', async ({
  page,
  request,
}, testInfo) => {
  await signIn(page, request, winner)
  await seed(winner)
  await page.goto('/challenge/E2EPRIZE')
  await expect(page.getByText('Your prize: Voucher PRIZE-4471')).toBeVisible()
  await expect(page.getByText('Collect it within 21 days.')).toBeVisible()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `Logs/screens/${testInfo.project.name}-contest-prize.png` })

  await page.context().clearCookies()
  await signIn(page, request, other)
  await seed(winner)
  await page.goto('/challenge/E2EPRIZE')
  await expect(page.getByText('You are in this challenge')).toBeVisible()
  await expect(page.getByText('PRIZE-4471')).toHaveCount(0)
})
