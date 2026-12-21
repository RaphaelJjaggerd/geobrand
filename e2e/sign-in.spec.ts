// Player sign-in (PRD §3.6): the Save your progress sheet, asked for only when needed.
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import postgres from 'postgres'

import { liveURL } from '../playwright.config'
import { dropPin, lockButton } from './pin'
import { signInAsOwner } from './sign-in-as-owner'
import { open, sheet, signInByLink } from './sign-in-by-link'

const anyReason =
  'An account keeps your streak, puts you on the leaderboard and lets you host rooms. Playing never needs one.'

test('Sign in asks a guest to sign in and says why', async ({ page }) => {
  await open(page)
  await expect(sheet(page)).toBeHidden()

  await page.getByRole('button', { name: 'Sign in', exact: true }).click()

  await expect(sheet(page).getByTestId('sign-in-reason')).toHaveText(anyReason)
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

  await signInByLink(page, request, email)

  const chip = page.getByTestId('account-chip')
  await expect(chip).toHaveText(`newcomer-${testInfo.project.name}`)
  // signed in, nothing asks again
  await page.getByRole('button', { name: 'Go Plus' }).click()
  await page.getByRole('button', { name: 'Get Plus' }).click()
  // signed in, the button goes to checkout (the stub, here)
  await expect(page).toHaveURL(/\/plus\?checkout=stub/)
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

  // the page's first session check goes through, which enables Get Plus; the one that says
  // who the player is is held back until after the tap
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let checks = 0
  await page.route('**/api/auth/get-session*', async (route) => {
    if (++checks > 1) await held
    await route.continue()
  })
  await page.goto('/plus')
  await page.getByRole('button', { name: 'Get Plus' }).click()
  await expect(sheet(page)).toBeHidden()

  release()
  // the session says who the player is: there is no sheet, and a second tap buys
  await expect(async () => {
    await page.getByRole('button', { name: 'Get Plus' }).click()
    await expect(page).toHaveURL(/\/plus\?checkout=stub/, { timeout: 1000 })
  }).toPass()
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

/** On the owner's Settings screen, which only the first server's test mail lets them reach. */
async function setFacebookFlag(page: Page, on: boolean) {
  await page.goto('/admin/settings')
  // a click before React takes over is lost, so tick and save until it holds
  await expect(async () => {
    await page.getByLabel('Facebook sign-in').setChecked(on)
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
  }).toPass()
}

test('the Facebook button shows only with the flag on and keys set', async ({
  page,
  request,
  browser,
}, testInfo) => {
  // a second browser for the player: cookies are shared between the two servers' ports
  const context = await browser.newContext({ viewport: testInfo.project.use.viewport })
  const player = await context.newPage()
  await player.route('https://www.facebook.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'Facebook' }),
  )
  const facebook = sheet(player).getByRole('button', { name: 'Continue with Facebook' })
  const google = sheet(player).getByRole('button', { name: 'Continue with Google' })
  /** Opens the sheet and waits until it has been told which methods the server offers. */
  async function openSheet(url: string) {
    const told = player.waitForResponse((r) => r.url().includes('/_serverFn/'))
    await open(player, url)
    await told
    await player.waitForLoadState('networkidle')
    await player.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(sheet(player).getByLabel('Email')).toBeVisible()
  }

  await signInAsOwner(page, request)
  try {
    // keys, flag off: the second server has made-up keys for both
    await setFacebookFlag(page, false)
    await expect(async () => {
      await openSheet(liveURL)
      await expect(google).toBeVisible({ timeout: 1000 })
      await expect(facebook).toHaveCount(0, { timeout: 1000 })
    }).toPass({ timeout: 15_000 })

    await setFacebookFlag(page, true)
    // flag on, no keys: the first server
    await openSheet(testInfo.project.use.baseURL!)
    await expect(facebook).toHaveCount(0)

    // flag on and keys; the second server keeps the old settings for a few seconds
    await expect(async () => {
      await openSheet(liveURL)
      await expect(facebook).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 15_000 })
    // between Google and email (PRD §3.6)
    const top = async (of: Locator) => (await of.boundingBox())!.y
    expect(await top(google)).toBeLessThan(await top(facebook))
    expect(await top(facebook)).toBeLessThan(await top(sheet(player).getByLabel('Email')))
    await player.screenshot({ path: testInfo.outputPath('sign-in-facebook.png') })

    await facebook.click()
    await expect(player).toHaveURL(/^https:\/\/www\.facebook\.com\//)
  } finally {
    // the other specs share this database
    await setFacebookFlag(page, false)
    await context.close()
  }
})

const didNotWork =
  'That sign-in did not work. The link may have expired or been used already: try again.'

test('a magic link that has been used already says so', async ({ page, request }, testInfo) => {
  const email = `twice-${testInfo.project.name}-${Date.now()}@example.com`
  await open(page)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signInByLink(page, request, email)
  const link = await mailedLink(request, email)
  await page.context().clearCookies()

  await open(page, link)

  await expect(sheet(page).getByRole('alert')).toHaveText(didNotWork)
  // said once: loading the page again is a fresh start
  await open(page, page.url())
  await expect(sheet(page)).toBeHidden()
})

// each email the sheet sends: how to reach its form, its button, the endpoint it calls
const sends = [
  {
    name: 'a sign-in link',
    toForm: async () => {},
    button: 'Send me a sign-in link',
    endpoint: '**/api/auth/sign-in/magic-link',
  },
  {
    name: 'a sign-up email',
    toForm: async (page: Page) => {
      await sheet(page).getByRole('button', { name: 'Use a password instead' }).click()
      await sheet(page).getByRole('button', { name: 'Create an account' }).click()
      await sheet(page).getByLabel('Password', { exact: true }).fill('some password')
    },
    button: 'Create account',
    endpoint: '**/api/auth/sign-up/email',
  },
  {
    name: 'a reset email',
    toForm: async (page: Page) => {
      await sheet(page).getByRole('button', { name: 'Use a password instead' }).click()
      await sheet(page).getByRole('button', { name: 'Forgot password?' }).click()
    },
    button: 'Send me a reset link',
    endpoint: '**/api/auth/request-password-reset',
  },
]

for (const send of sends)
  for (const trouble of ['refuses', 'throws'] as const)
    test(`${send.name}: Sending while it waits, then Try again when the server ${trouble}, then Sent`, async ({
      page,
    }, testInfo) => {
      const email = `sender-${testInfo.project.name}-${Date.now()}@example.com`
      await open(page)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await send.toForm(page)
      await sheet(page).getByLabel('Email').fill(email)
      const button = sheet(page).getByRole('button', { name: send.button })

      // held until released, so the waiting state can be seen
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      await page.route(send.endpoint, async (route) => {
        await held
        if (trouble === 'throws') await route.abort('connectionrefused')
        else await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
      })
      await button.click()
      const sending = sheet(page).getByRole('button', { name: 'Sending…' })
      await expect(sending).toBeDisabled()
      release()

      const alert = sheet(page).getByRole('alert')
      await expect(alert).toHaveText('That did not go through.')
      // free again: the form's own button works, and Try again is offered
      await expect(button).toBeEnabled()
      await page.unroute(send.endpoint)
      await sheet(page).getByRole('button', { name: 'Try again' }).click()

      const sent = sheet(page).getByRole('status')
      await expect(sent).toContainText(email)
      await expect(alert).toHaveCount(0)
      const again = sheet(page).getByRole('button', { name: 'Send again' })
      await expect(again).toBeEnabled()
      await expect(button).toBeEnabled()
      await page.screenshot({ path: 'Logs/screens/' + testInfo.project.name + '-sign-in-sent.png' })
      // pressed: it asks the server once more
      const asked = page.waitForRequest(send.endpoint)
      await again.click()
      await asked
    })

test('a provider that fails says so, and offers no Try again that would mail the email form', async ({
  page,
}) => {
  await open(page, liveURL)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await sheet(page).getByLabel('Email').fill('typed@example.com')
  await page.route('**/api/auth/sign-in/social', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
  )
  await sheet(page).getByRole('button', { name: 'Continue with Google' }).click()
  await expect(sheet(page).getByRole('alert')).toHaveText('That did not go through.')
  await expect(sheet(page).getByRole('button', { name: 'Try again' })).toHaveCount(0)
})

test('cancelling at Google comes back to the app, which says so', async ({ page }) => {
  await page.route('https://accounts.google.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'Google' }),
  )
  await open(page, liveURL)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await sheet(page).getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//)
  const state = new URL(page.url()).searchParams.get('state')!

  // where Google sends a player who says no
  await page.goto(`${liveURL}/api/auth/callback/google?error=access_denied&state=${state}`)

  await expect(sheet(page).getByRole('alert')).toHaveText(didNotWork)
})

const accountSheet = (page: Page) => page.getByRole('dialog', { name: 'Your account' })

/** The link in the last mail to this address, from the test mail route. */
async function mailedLink(request: APIRequestContext, email: string) {
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  return text.match(/https?:\/\/\S+/)![0]
}

/** From the home screen: opens the sheet on its password form and fills it in. */
async function fillPasswordForm(page: Page, email: string, password: string) {
  await page.getByTestId('account-chip').getByRole('button').click()
  await sheet(page).getByRole('button', { name: 'Use a password instead' }).click()
  await sheet(page).getByLabel('Email').fill(email)
  await sheet(page).getByLabel('Password', { exact: true }).fill(password)
}

test('email and password: sign up, verify, sign out, reset the password, sign in again', async ({
  page,
  request,
}, testInfo) => {
  const name = `keyed-${testInfo.project.name}-${Date.now()}`
  const email = `${name}@example.com`
  const chip = page.getByTestId('account-chip')
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    // a guest with a play, which should follow them
    await page.goto('/play')
    await dropPin(page)
    await lockButton(page).click()
    await expect(page.getByRole('button', { name: 'Report this answer' })).toBeVisible()
    const session = await page.request.get('/api/auth/get-session')
    const guest = ((await session.json()) as { user: { id: string } }).user.id
    const [play] = await db`select id from plays where user_id = ${guest}`

    await open(page)
    await chip.getByRole('button').click()
    await sheet(page).getByRole('button', { name: 'Use a password instead' }).click()
    await sheet(page).getByRole('button', { name: 'Create an account' }).click()
    await sheet(page).getByLabel('Email').fill(email)
    await sheet(page).getByLabel('Password', { exact: true }).fill('first password')
    await sheet(page).getByRole('button', { name: 'Create account' }).click()
    await expect(sheet(page).getByRole('status')).toContainText(
      'Check your email to confirm your address.',
    )

    await open(page, await mailedLink(request, email))
    await expect(chip).toHaveText(name)
    const [account] = await db`select id from "user" where email = ${email}`
    const [moved] = await db`select user_id from plays where id = ${play!.id}`
    expect(moved?.user_id).toBe(account!.id)

    await chip.getByRole('button').click()
    await accountSheet(page).getByRole('button', { name: 'Sign out' }).click()
    await expect(chip).toHaveText('Sign in')

    await chip.getByRole('button').click()
    await sheet(page).getByRole('button', { name: 'Use a password instead' }).click()
    await sheet(page).getByRole('button', { name: 'Forgot password?' }).click()
    await sheet(page).getByLabel('Email').fill(email)
    await sheet(page).getByRole('button', { name: 'Send me a reset link' }).click()
    await expect(sheet(page).getByRole('status')).toContainText(
      `If ${email} has an account, a reset link is on its way.`,
    )

    await page.goto(await mailedLink(request, email))
    // typing before React has taken over the page is lost
    await expect(async () => {
      await page.getByLabel('New password').fill('second password')
      await page.getByRole('button', { name: 'Save new password' }).click()
      await expect(page.getByRole('status')).toContainText('Password changed.', { timeout: 1000 })
    }).toPass()
    await page.getByRole('link', { name: 'Back to today' }).click()
    await expect(page.locator('.globe canvas')).toBeVisible()
    await expect(chip).toHaveText('Sign in')

    await fillPasswordForm(page, email, 'first password')
    await sheet(page).getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(sheet(page).getByRole('alert')).toHaveText('Wrong email or password.')
    await sheet(page).getByLabel('Password', { exact: true }).fill('second password')
    await sheet(page).getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(chip).toHaveText(name)

    await chip.getByRole('button').click()
    await accountSheet(page).getByLabel('Current password').fill('not the password')
    await accountSheet(page).getByLabel('New password').fill('third password')
    await accountSheet(page).getByRole('button', { name: 'Change password' }).click()
    await expect(accountSheet(page).getByRole('alert')).toHaveText(
      'That is not your current password.',
    )
    await accountSheet(page).getByLabel('Current password').fill('second password')
    await accountSheet(page).getByRole('button', { name: 'Change password' }).click()
    await expect(accountSheet(page).getByRole('status')).toHaveText('Password changed.')
  } finally {
    await db.end()
  }
})

for (const search of ['?error=INVALID_TOKEN', '', '?token[]=1'])
  test(`a reset page opened with "${search}" says the link no longer works`, async ({ page }) => {
    await page.goto(`/reset-password${search}`)

    await expect(page.getByRole('alert')).toContainText('That reset link no longer works.')
    await expect(page.getByLabel('New password')).toHaveCount(0)
  })

test('Your account: change the nickname, then delete the account', async ({
  page,
  request,
}, testInfo) => {
  const name = `leaver-${testInfo.project.name}-${Date.now()}`
  const email = `${name}@example.com`
  const chip = page.getByTestId('account-chip')
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await open(page)
    await chip.getByRole('button').click()
    await signInByLink(page, request, email)
    await expect(chip).toHaveText(name)

    await chip.getByRole('button').click()
    const nickname = accountSheet(page).getByLabel('Nickname')
    await expect(nickname).toHaveValue(name)
    await nickname.fill('Globetrotter')
    await accountSheet(page).getByRole('button', { name: 'Save nickname' }).click()
    await expect(accountSheet(page).getByRole('status')).toHaveText('Nickname saved.')
    await expect(chip).toHaveText('Globetrotter')
    await open(page)
    await expect(chip).toHaveText('Globetrotter')

    // a session over a day old is told to sign in again
    await chip.getByRole('button').click()
    const [account] = await db`select id from "user" where email = ${email}`
    await db`update session set created_at = now() - interval '25 hours' where user_id = ${account!.id}`
    const ask = accountSheet(page).getByRole('button', { name: 'Delete account' })
    const confirm = accountSheet(page).getByRole('button', { name: 'Delete for good' })
    await ask.click()
    await confirm.click()
    await expect(accountSheet(page).getByRole('alert')).toHaveText(
      'To delete your account, first sign out and sign in again.',
    )
    await db`update session set created_at = now() where user_id = ${account!.id}`

    // asked twice, and the first can be taken back
    await accountSheet(page).getByRole('button', { name: 'Keep my account' }).click()
    await expect(confirm).toHaveCount(0)
    await ask.click()
    // the last refusal is not shown again
    await expect(accountSheet(page).getByRole('alert')).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('delete-account.png') })
    await confirm.click()

    await expect(chip).toHaveText('Sign in')
    expect(await db`select id from "user" where email = ${email}`).toHaveLength(0)
  } finally {
    await db.end()
  }
})
