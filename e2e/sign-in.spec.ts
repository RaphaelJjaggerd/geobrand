// Player sign-in (PRD §3.6): the Save your progress sheet, asked for only when needed.
import { expect, test, type Page } from '@playwright/test'

import { liveURL } from '../playwright.config'

const anyReason =
  'An account keeps your streak, puts you on the leaderboard and lets you host rooms. Playing never needs one.'

async function open(page: Page, url = '/') {
  await page.goto(url)
  // the canvas is drawn by an effect, so React has taken over the page
  await expect(page.locator('.globe canvas')).toBeVisible()
}

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Save your progress' })

for (const { button, reason } of [
  { button: 'Sign in', reason: anyReason },
  { button: 'Go Plus', reason: 'Create an account first, so your Plus is never lost.' },
  {
    button: 'Play friends',
    reason: 'Hosting a room needs a free account. Friends can join without one.',
  },
])
  test(`${button} asks a guest to sign in and says why`, async ({ page }) => {
    await open(page)
    await expect(sheet(page)).toBeHidden()

    await page.getByRole('button', { name: button, exact: true }).click()

    await expect(sheet(page).getByTestId('sign-in-reason')).toHaveText(reason)
  })

test('a magic link signs a new player in under the first part of their email', async ({
  page,
  request,
}, testInfo) => {
  // one address per project: both share the database, and this one must be new
  const email = `newcomer-${testInfo.project.name}@example.com`
  await open(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  // no Google keys on this server, so there is no Google button
  await expect(sheet(page).getByLabel('Email')).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: 'Continue with Google' })).toHaveCount(0)

  await sheet(page).getByLabel('Email').fill(email)
  await sheet(page).getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Check your email for the link.')
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  await open(page, text.match(/https?:\/\/\S+/)![0])

  const chip = page.getByTestId('account-chip')
  await expect(chip).toHaveText(`newcomer-${testInfo.project.name}`)
  // signed in, nothing asks again
  await page.getByRole('button', { name: 'Go Plus' }).click()
  await expect(page.getByRole('status').getByText('Coming soon.')).toBeVisible()
  await expect(sheet(page)).toBeHidden()
})

test('with Google keys the sheet leads with Google, which goes to Google', async ({ page }) => {
  // only the second server has (made up) keys; Google's own page is stood in for
  await page.route('https://accounts.google.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'Google' }),
  )
  await open(page, liveURL)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const google = sheet(page).getByRole('button', { name: 'Continue with Google' })
  await expect(google).toBeVisible()
  expect((await google.boundingBox())!.y).toBeLessThan(
    (await sheet(page).getByLabel('Email').boundingBox())!.y,
  )

  await google.click()

  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//)
})
