// Player sign-in (PRD §3.6): the Save your progress sheet, asked for only when needed.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import postgres from 'postgres'

import { liveURL } from '../playwright.config'
import { dropPin, lockButton } from './pin'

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

/** From the open sheet: asks for a link, reads it from the test mail route and opens it. */
async function signInByLink(page: Page, request: APIRequestContext, email: string) {
  await sheet(page).getByLabel('Email').fill(email)
  await sheet(page).getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Check your email for the link.')
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  await open(page, text.match(/https?:\/\/\S+/)![0])
}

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

  await signInByLink(page, request, email)

  const chip = page.getByTestId('account-chip')
  await expect(chip).toHaveText(`newcomer-${testInfo.project.name}`)
  // signed in, nothing asks again
  await page.getByRole('button', { name: 'Go Plus' }).click()
  await expect(page.getByRole('status').getByText('Coming soon.')).toBeVisible()
  await expect(sheet(page)).toBeHidden()
})

test("with no Google keys, a magic link moves a guest's play and report to the account", async ({
  page,
  request,
}, testInfo) => {
  // new every run: an account kept from an earlier run may have played today's round,
  // and then its play stays and the guest's is dropped
  const name = `mover-${testInfo.project.name}-${Date.now()}`
  const email = `${name}@example.com`
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await page.goto('/play')
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: 'Report this answer' }).click()
    const report = page.getByRole('dialog', { name: 'Report this answer' })
    await report.getByRole('button', { name: 'Founded elsewhere' }).click()
    await report.getByRole('button', { name: 'Send report' }).click()
    await expect(page.getByRole('button', { name: 'Report sent' })).toBeDisabled()
    const session = await page.request.get('/api/auth/get-session')
    const guest = ((await session.json()) as { user: { id: string } }).user.id
    const [play] = await db`select id from plays where user_id = ${guest}`
    const [sent] = await db`select id from reports where user_id = ${guest}`

    await open(page)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(sheet(page).getByRole('button', { name: 'Continue with Google' })).toHaveCount(0)
    await signInByLink(page, request, email)
    await expect(page.getByTestId('account-chip')).toHaveText(name)

    const [account] = await db`select id from "user" where email = ${email}`
    const [movedPlay] = await db`select user_id from plays where id = ${play!.id}`
    const [movedReport] = await db`select user_id from reports where id = ${sent!.id}`
    expect(movedPlay?.user_id).toBe(account!.id)
    expect(movedReport?.user_id).toBe(account!.id)
    // three open reports send an entry to review, and other specs report today's entries too
    await db`delete from reports where id = ${sent!.id}`
  } finally {
    await db.end()
  }
})

test('a signed-in player who taps before the session is read is not asked to sign in', async ({
  page,
  request,
}, testInfo) => {
  await open(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signInByLink(page, request, `early-${testInfo.project.name}@example.com`)
  const chip = page.getByTestId('account-chip')
  await expect(chip).toHaveText(`early-${testInfo.project.name}`)

  // the session is held back until after the tap
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/auth/get-session*', async (route) => {
    await held
    await route.continue()
  })
  await open(page)
  await page.getByRole('button', { name: 'Go Plus' }).click()
  await expect(sheet(page)).toBeHidden()

  release()
  await expect(chip).toHaveText(`early-${testInfo.project.name}`)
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
