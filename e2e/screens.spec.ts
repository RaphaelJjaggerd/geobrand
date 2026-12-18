// Screenshots of every screen and sheet at phone and web (PRD §3.12), saved to Logs/screens/
// (not committed) so a builder and a reviewer can open them. Each test asserts the screen it
// shoots is showing, so a screenshot is never of the wrong thing.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import postgres from 'postgres'

import { kenyaURL } from '../playwright.config'
import { makeAccount } from './make-account'
import { makePlus } from './make-plus'
import { dropPin, lockButton } from './pin'
import { playRoomGame, roomOfTwo } from './room-of-two'
import { setFlag, setFlagAsOwner } from './set-flag'
import { signInAsOwner } from './sign-in-as-owner'
import { open, sheet, signInByLink } from './sign-in-by-link'

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  // a sheet slides in and the globe turns: let the page settle before the picture
  await page.waitForTimeout(600)
  await page.screenshot({ path: `Logs/screens/${testInfo.project.name}-${name}.png` })
}

test('Today, the Practice sheet, Help and the sign-in sheet', async ({ page }, testInfo) => {
  await open(page)
  await expect(page.getByTestId('today-card')).toBeVisible()
  // screen: /
  await shoot(page, testInfo, 'today')

  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(page.getByRole('dialog', { name: 'Practice' })).toBeVisible()
  await shoot(page, testInfo, 'practice-sheet')
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(page.getByRole('dialog', { name: 'How to play' })).toBeVisible()
  await shoot(page, testInfo, 'help')
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(sheet(page)).toBeVisible()
  await shoot(page, testInfo, 'sign-in-sheet')
})

test('Play friends, and the lobby of a room', async ({ page, browser, request }, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  const friend = await browser.newContext({ ...testInfo.project.use })
  try {
    await open(page)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await signInByLink(page, request, `screens-${testInfo.project.name}@example.com`)
    await page.getByRole('button', { name: 'Play friends' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Play friends' })).toBeVisible()
    // screen: /rooms
    await shoot(page, testInfo, 'rooms')
    await page.getByRole('button', { name: 'Start a room' }).click()
    const code = await page.getByTestId('room-code').innerText()

    const other = await friend.newPage()
    await other.goto(`/rooms?join=${code}`)
    await other.getByLabel('Your nickname').fill('Bea')
    await other.getByRole('button', { name: 'Join' }).click()
    await expect(page.getByTestId('players').getByRole('listitem')).toHaveCount(2)
    await shoot(page, testInfo, 'rooms-lobby')
  } finally {
    await friend.close()
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  }
})

test('A game in a room: the entry and the reveal', async ({ page, browser, request }, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  const { friend, close } = await roomOfTwo(
    { page, request, browser },
    testInfo,
    `screens-game-${testInfo.project.name}@example.com`,
  )
  try {
    await page.getByRole('button', { name: 'Start the game' }).click()
    await dropPin(page)
    await dropPin(friend)
    // the room play screen, on /rooms
    await shoot(page, testInfo, 'rooms-play')
    await lockButton(page).click()
    await lockButton(friend).click()
    await expect(page.getByTestId('scoreboard')).toBeVisible()
    await shoot(page, testInfo, 'rooms-reveal')
  } finally {
    await close()
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  }
})

test('A room: the final standings', async ({ page, browser, request }, testInfo) => {
  test.setTimeout(120_000)
  await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  const { friend, close } = await roomOfTwo(
    { page, request, browser },
    testInfo,
    `screens-standings-${testInfo.project.name}@example.com`,
  )
  try {
    await playRoomGame(page, friend)
    await page.getByRole('button', { name: 'See the standings' }).click()
    await expect(page.getByTestId('standings-rows').getByRole('listitem')).toHaveCount(2)
    // the room standings, on /rooms
    await shoot(page, testInfo, 'rooms-standings')
  } finally {
    await close()
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  }
})

test('Play: an entry, its reveal and the results', async ({ page }, testInfo) => {
  await page.goto('/play')
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('1: playing')
  await dropPin(page)
  // screen: /play
  await shoot(page, testInfo, 'play-entry')

  await lockButton(page).click()
  await expect(page.getByTestId('status')).toBeVisible()
  await shoot(page, testInfo, 'play-reveal')

  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
    if (i < 4) {
      await dropPin(page)
      await lockButton(page).click()
      await expect(page.getByTestId('status')).toBeVisible()
    }
  }
  await expect(page.getByTestId('results-total')).toBeVisible()
  await shoot(page, testInfo, 'results')
})

test('Play: the out-of-hints sheet with the ad offer, and the test ad', async ({
  page,
  browser,
}, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Ads', true)
  try {
    await page.goto('/play')
    await expect(page.getByTestId('entry-name')).not.toBeEmpty()
    await page.getByRole('button', { name: 'Hint', exact: true }).click()
    await expect(page.getByTestId('hint')).toBeVisible()
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
    await page.getByRole('button', { name: 'Hint', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Watch a short ad for a hint' })).toBeVisible()
    await shoot(page, testInfo, 'play-ad-offer')

    await page.getByRole('button', { name: 'Watch a short ad for a hint' }).click()
    await expect(page.getByRole('dialog', { name: 'Test ad' })).toBeVisible()
    await shoot(page, testInfo, 'play-ad')
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Ads', false)
  }
})

test('Archive, Plus and Places', async ({ page }, testInfo) => {
  await page.goto('/archive')
  await expect(page.getByRole('heading', { level: 1, name: 'Archive' })).toBeVisible()
  // screen: /archive
  await shoot(page, testInfo, 'archive')

  await page.goto('/plus')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // screen: /plus
  await shoot(page, testInfo, 'plus')

  await page.goto('/places')
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  // screen: /places
  await shoot(page, testInfo, 'places')
})

test('Practice, Stats and the reset-password page', async ({ page }, testInfo) => {
  await page.goto('/practice')
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('1: playing')
  // screen: /practice
  await shoot(page, testInfo, 'practice')

  await page.goto('/stats')
  await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible()
  // screen: /stats
  await shoot(page, testInfo, 'stats')

  await page.goto('/reset-password?token=not-a-real-token')
  await expect(page.getByRole('heading', { level: 1, name: 'Choose a new password' })).toBeVisible()
  // screen: /reset-password
  await shoot(page, testInfo, 'reset-password')
})

test('Admin: the sign-in page and every panel screen', async ({ page, request }, testInfo) => {
  await page.goto('/admin/sign-in')
  await expect(page.getByRole('heading', { level: 1, name: 'Admin sign-in' })).toBeVisible()
  // screen: /admin/sign-in
  await shoot(page, testInfo, 'admin-sign-in')

  await signInAsOwner(page, request)
  const nav = page.getByRole('navigation', { name: 'Admin screens' })
  // the loop shoots these, one per nav link:
  // screen: /admin/_panel/
  // screen: /admin/_panel/entries
  // screen: /admin/_panel/categories
  // screen: /admin/_panel/rounds
  // screen: /admin/_panel/review
  // screen: /admin/_panel/players
  // screen: /admin/_panel/analytics
  // screen: /admin/_panel/settings
  // screen: /admin/_panel/audit
  // screen: /admin/_panel/contests
  for (const [label, shot] of [
    ['Overview', 'admin-overview'],
    ['Entries', 'admin-entries'],
    ['Categories', 'admin-categories'],
    ['Rounds', 'admin-rounds'],
    ['Review queue', 'admin-review'],
    ['Players', 'admin-players'],
    ['Analytics', 'admin-analytics'],
    ['Settings', 'admin-settings'],
    ['Audit log', 'admin-audit'],
    ['Contests', 'admin-contests'],
  ] as const) {
    await nav.getByRole('link', { name: label, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible()
    await shoot(page, testInfo, shot)
  }

  // a contest made through the form, then its partner logo; the code is this project's own,
  // since phone and web share the database
  await nav.getByRole('link', { name: 'Contests', exact: true }).click()
  await page.getByRole('button', { name: 'New contest' }).click()
  const code = `SHOT${testInfo.project.name}${Date.now() % 100000}`.toUpperCase()
  await page.getByLabel('Partner name').fill('Java House')
  await page.getByLabel('Join code').fill(code.toLowerCase())
  await page.getByLabel('Prize', { exact: true }).fill('A coffee voucher for two')
  await page.getByLabel('City').fill('Nairobi')
  await page.getByLabel('First day').fill('2030-04-07')
  await page.getByLabel('Last day').fill('2030-04-01')
  await page.getByLabel('Terms').fill('Entry is free. Skill decides. Collect within 14 days.')
  await page.getByRole('button', { name: 'Save contest' }).click()
  await expect(page.getByRole('alert')).toHaveText('The last day is before the first day')
  await page.getByLabel('Last day').fill('2030-04-14')
  await page.getByRole('button', { name: 'Save contest' }).click()
  const form = page.getByRole('form', { name: `Edit ${code}` })
  await expect(form).toBeVisible()
  await form.getByLabel(/^Partner logo/).setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 96, height: 96 } }),
  })
  const logo = form.getByRole('img', { name: 'Java House logo' })
  await expect(logo).toBeVisible()
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(96)
  await form.getByRole('heading').scrollIntoViewIfNeeded()
  await shoot(page, testInfo, 'admin-contest-edit')
  await page.getByRole('button', { name: 'Save contest' }).scrollIntoViewIfNeeded()
  await shoot(page, testInfo, 'admin-contest-edit-end')

  // the Results panel of that contest: no day has ended in 2030, so it shows the empty state
  await page.getByRole('button', { name: `Results of ${code}` }).click()
  const results = page.getByRole('region', { name: `Results of ${code}` })
  await expect(results.getByText('No day is settled yet', { exact: false })).toBeVisible()
  await results.scrollIntoViewIfNeeded()
  await shoot(page, testInfo, 'admin-contest-results-empty')

  // a settled day with two winners (one with a long email) and a disqualified member, seeded
  const ids = [`shotwin-${testInfo.project.name}-1`, `shotwin-${testInfo.project.name}-2`]
  const lost = `shotwin-${testInfo.project.name}-3`
  const seed = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    const [contest] = await seed`select id from contests where code = ${code}`
    await seed`delete from "user" where id like ${`shotwin-${testInfo.project.name}-%`}`
    const people = [
      [
        ids[0]!,
        'Amina',
        `amina.wanjiru.kamau.longname.${testInfo.project.name}@a-rather-long-company-domain.example.com`,
      ],
      [ids[1]!, 'Otieno', `${ids[1]}@example.com`],
      [lost, 'Brian', `${lost}@example.com`],
    ] as const
    for (const [id, nick, email] of people) {
      await seed`insert into "user" (id, name, nickname, email, email_verified)
        values (${id}, ${nick}, ${nick}, ${email}, true)`
      await seed`insert into contest_members (contest_id, user_id, created_at)
        values (${contest!.id}, ${id}, now() - interval '2 days')`
    }
    await seed`update contest_members set disqualified_at = now(),
      disqualified_reason = 'Played on two accounts, found by comparing devices'
      where contest_id = ${contest!.id} and user_id = ${lost}`
    await seed`insert into contest_days (contest_id, day) values (${contest!.id}, '2030-04-07')`
    await seed`insert into contest_winners (contest_id, day, place, user_id, total) values
      (${contest!.id}, '2030-04-07', 1, ${ids[0]!}, 1480), (${contest!.id}, '2030-04-07', 2, ${ids[1]!}, 1210)`
  } finally {
    await seed.end()
  }
  await page.reload()
  await page.getByRole('button', { name: `Results of ${code}` }).click()
  const winnerRow = results.locator('form').first()
  await expect(winnerRow).toContainText('Place 1: Amina')
  await expect(results.getByRole('button', { name: 'Disqualify' })).toHaveCount(2)
  await expect(results.getByText('Brian: Played on two accounts', { exact: false })).toBeVisible()
  await results.scrollIntoViewIfNeeded()
  await shoot(page, testInfo, 'admin-contest-results')

  // a prize saved for place 2 is emailed to that winner
  await results.getByLabel('Prize for Otieno').fill('Voucher SHOT-2030')
  await results.getByRole('button', { name: 'Save prize' }).nth(1).click()
  await expect(async () => {
    const mailed = await page.request.get(`/api/test/mail?to=${ids[1]}@example.com`)
    expect(mailed.status()).toBe(200)
    expect(((await mailed.json()) as { text: string }).text).toContain('Voucher SHOT-2030')
  }).toPass()
  await results.scrollIntoViewIfNeeded()
  await shoot(page, testInfo, 'admin-contest-results-prize')

  // disqualifying place 1 takes the row off the day and lists the player with the reason
  await winnerRow.getByLabel('Reason to disqualify Amina').fill('Used a second account')
  await winnerRow.getByRole('button', { name: 'Disqualify' }).click()
  await expect(results.getByText('Amina: Used a second account')).toBeVisible()
  await expect(results.getByText('Place 1: Amina')).toHaveCount(0)
  await results.scrollIntoViewIfNeeded()
  await shoot(page, testInfo, 'admin-contest-results-after')

  // the Legal pages fieldset is below the top of Settings: scroll to it and shoot it too
  await nav.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByText('Legal pages', { exact: true }).scrollIntoViewIfNeeded()
  await expect(page.getByLabel('Contact address')).toBeInViewport()
  await shoot(page, testInfo, 'admin-settings-legal')

  // the entry editor: an existing entry, opened from an Entries row
  await nav.getByRole('link', { name: 'Entries', exact: true }).click()
  await page.getByRole('rowheader').getByRole('link').first().click()
  await expect(page.getByRole('heading', { level: 1, name: /^Edit / })).toBeVisible()
  // screen: /admin/_panel/entry/$id
  await shoot(page, testInfo, 'admin-entry')
})

test('Plus for a subscriber, with its Manage subscription button', async ({ page }, testInfo) => {
  await page.goto('/plus')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // the guest is created by the page; wait for the session
  await expect
    .poll(async () => (await page.request.get('/api/auth/get-session')).text())
    .not.toBe('null')
  await makePlus(page, { subscriber: true })
  await page.reload()
  const manage = page.getByRole('button', { name: 'Manage subscription' })
  await expect(manage).toBeVisible()
  await shoot(page, testInfo, 'plus-subscriber')

  // with no Stripe key the portal is the stub, which comes back to the Plus page
  await manage.click()
  await expect(page).toHaveURL(/portal=stub/)
})

test('Plus for a subscriber whose Plus lapsed but whose subscription has not ended', async ({
  page,
}, testInfo) => {
  await page.goto('/plus')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect
    .poll(async () => (await page.request.get('/api/auth/get-session')).text())
    .not.toBe('null')
  await makePlus(page, { subscriber: true, lapsed: true })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Manage subscription' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Get Plus' })).toBeDisabled()
  await expect(page.getByText('Your subscription has not ended.')).toBeVisible()
  await shoot(page, testInfo, 'plus-lapsed-subscriber')
})

test.describe('from Kenya', () => {
  test.use({ baseURL: kenyaURL })

  test('Plus for a player in Kenya with the Paystack flag on', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    await signInAsOwner(page, request)
    try {
      await setFlag(page, 'Paystack', true)
      const player = await browser.newContext({ ...testInfo.project.use, baseURL: kenyaURL })
      try {
        const view = await player.newPage()
        await view.goto('/plus')
        await expect(view.getByText('You pay on Paystack’s secure page.')).toBeVisible()
        await expect(view.getByRole('button', { name: 'Pay with Stripe instead' })).toBeVisible()
        await shoot(view, testInfo, 'plus-paystack')
      } finally {
        await player.close()
      }
    } finally {
      await setFlag(page, 'Paystack', false)
    }
  })
})

test('Admin: the Payments log with a row, and a player page with a Plus row', async ({
  page,
  playwright,
  baseURL,
}, testInfo) => {
  const name = `screens-${testInfo.project.name}-${Date.now()}`
  const email = `${name}@example.com`
  const player = await playwright.request.newContext({ baseURL })
  await makeAccount(player, email, new URL(baseURL!).origin)
  const owner = await playwright.request.newContext({ baseURL })
  await signInAsOwner(page, owner)

  const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await sql`insert into payments (user_id, provider, provider_ref, amount, currency, kind, status)
      select id, 'paystack', ${name}, 29900, 'KES', 'yearly', 'refunded' from "user" where email = ${email}`
  } finally {
    await sql.end()
  }

  await page.getByRole('link', { name: 'Payments' }).click()
  await page.getByLabel('Status').selectOption('refunded')
  await page.getByLabel('Provider').selectOption('paystack')
  await expect(page.getByRole('cell', { name: email })).toBeVisible()
  // screen: /admin/_panel/payments
  await shoot(page, testInfo, 'admin-payments')

  await page.getByRole('link', { name: 'Players' }).click()
  await page.getByLabel('Search by email or nickname').fill(name)
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByRole('link', { name: email }).click()
  await page.getByRole('button', { name: 'For life' }).click()
  await expect(page.getByText('lifetime by admin, for life')).toBeVisible()
  // screen: /admin/_panel/player/$id
  await shoot(page, testInfo, 'admin-player-plus')

  await page.getByLabel('Reason for the ban (only you see it)').fill('Used a second account')
  await page.getByRole('button', { name: 'Ban', exact: true }).click()
  await expect(page.getByText('Banned: Used a second account')).toBeVisible()
  // screen: /admin/_panel/player/$id, banned
  await shoot(page, testInfo, 'admin-player-banned')

  await player.dispose()
  await owner.dispose()
})

test("A places room: a country's play and reveal, and a city's", async ({
  page,
  browser,
  request,
}, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  const { friend, close } = await roomOfTwo(
    { page, request, browser },
    testInfo,
    `screens-places-room-${testInfo.project.name}@example.com`,
    async (host) => {
      await makePlus(host)
      await host.reload()
      await host.getByLabel(/^Round/).selectOption('places')
    },
  )
  try {
    await page.getByRole('button', { name: 'Start the game' }).click()
    await expect(page.getByText('Pin this country')).toBeVisible()
    await dropPin(page)
    await dropPin(friend)
    // the places room's play screen, on /rooms
    await shoot(page, testInfo, 'rooms-places-play')
    await lockButton(page).click()
    await lockButton(friend).click()
    await expect(page.getByTestId('scoreboard')).toBeVisible()
    await shoot(page, testInfo, 'rooms-places-reveal')
  } finally {
    await close()
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  }
})

test('Admin: the Rooms screen with a live room', async ({ page, browser, request }, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Rooms', true)
  const { close } = await roomOfTwo(
    { page, request, browser },
    testInfo,
    `screens-admin-rooms-${testInfo.project.name}@example.com`,
  )
  const code = await page.getByTestId('room-code').innerText()
  const context = await browser.newContext({ ...testInfo.project.use })
  try {
    const admin = await context.newPage()
    await signInAsOwner(admin, context.request)
    await admin
      .getByRole('navigation', { name: 'Admin screens' })
      .getByRole('link', { name: 'Rooms', exact: true })
      .click()
    await expect(admin.getByRole('heading', { level: 1, name: 'Rooms' })).toBeVisible()
    await expect(admin.getByRole('heading', { name: code })).toBeVisible()
    // screen: /admin/_panel/rooms
    await shoot(admin, testInfo, 'admin-rooms')
  } finally {
    await context.close()
    await close()
    await setFlagAsOwner(browser, testInfo, 'Rooms', false)
  }
})

async function legalShot(page: Page, testInfo: TestInfo, name: string) {
  await page.goto(`/${name}`)
  await expect(page.getByTestId('legal-text')).toBeVisible()
  await shoot(page, testInfo, name)
}

test('The privacy page', async ({ page }, testInfo) => {
  // screen: /privacy
  await legalShot(page, testInfo, 'privacy')
})

test('The terms page', async ({ page }, testInfo) => {
  // screen: /terms
  await legalShot(page, testInfo, 'terms')
})

test('The refunds page', async ({ page }, testInfo) => {
  // screen: /refunds
  await legalShot(page, testInfo, 'refunds')
})

test('The preview: the landing page and the Plus page', async ({ page, browser }, testInfo) => {
  // its own running contest, so the shot does not depend on rows other specs left behind
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from contests where code = 'SHOTLAND'`
    await db`insert into contests (code, partner_name, prize, country, city, first_day, last_day,
      winners_per_day, claim_days, terms)
      values ('SHOTLAND', 'Java House', 'A coffee voucher for two', 'KE', 'Nairobi',
      current_date - 1, current_date + 30, 1, 14, 'Entry is free, no purchase.')`
  } finally {
    await db.end()
  }
  await setFlagAsOwner(browser, testInfo, 'Preview', true)
  try {
    await open(page)
    await expect(page.getByRole('button', { name: 'Sign up or sign in' })).toBeVisible()
    await expect(page.locator('a[href="/contest/SHOTLAND"]')).toBeVisible()
    // screen: /
    await shoot(page, testInfo, 'landing')

    await page.goto('/plus')
    await expect(page.getByText('Plus goes on sale at launch.')).toBeVisible()
    await shoot(page, testInfo, 'plus-preview')
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Preview', false)
  }
})

test('A contest page', async ({ page }, testInfo) => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from contests where code = 'SHOTJOIN'`
    await db`insert into contests (code, partner_name, prize, country, city, first_day, last_day,
      winners_per_day, claim_days, terms)
      values ('SHOTJOIN', 'Java House', 'A coffee voucher for two', 'KE', 'Nairobi',
      current_date - 1, current_date + 30, 2, 14, 'Entry is free, no purchase. Skill decides.')`
    // three members with a finished daily play today, so the shot shows a filled board
    const [contest] = await db`select id from contests where code = 'SHOTJOIN'`
    const [round] = await db`select id, entry_ids from rounds
      where date = (now() at time zone 'Africa/Nairobi')::date`
    await db`delete from "user" where id like 'shotboard-%'`
    const players = [
      ['shotboard-1', 'Amina', 1480],
      ['shotboard-2', 'Wanjiru the Quick', 1210],
      ['shotboard-3', 'Otieno', 830],
    ] as const
    for (const [id, nick, total] of players) {
      await db`insert into "user" (id, name, nickname, email, email_verified)
        values (${id}, ${nick}, ${nick}, ${id + '@example.com'}, true)`
      await db`insert into contest_members (contest_id, user_id, created_at)
        values (${contest!.id}, ${id}, now() - interval '2 days')`
      const [play] = await db`insert into plays (user_id, round_id, mode, started_at, finished_at,
        total, client_date)
        values (${id}, ${round!.id}, 'daily', now() - interval '1 minute', now(), ${total},
        (now() at time zone 'Africa/Nairobi')::date) returning id`
      await db`insert into guesses (play_id, user_id, entry_id, idx, shown_at, guessed_at, points,
        hinted)
        values (${play!.id}, ${id}, ${round!.entry_ids[0]}, 0, now(), now(), ${total}, false)`
    }
  } finally {
    await db.end()
  }
  await page.goto('/contest/SHOTJOIN')
  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Contest board' }).getByRole('listitem')).toHaveCount(
    3,
  )
  // screen: /contest/$code
  await shoot(page, testInfo, 'contest')
})

test.describe('as a contest member in Kenya', () => {
  test.use({ baseURL: kenyaURL, timezoneId: 'Africa/Nairobi' })

  test('The hint warning, the result with a place, and the Contests page', async ({
    page,
    request,
  }, testInfo) => {
    const email = `screens-views-${testInfo.project.name}@example.com`
    const db = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await db`delete from contests where code in ('SHOTVIEW', 'SHOTOPEN')`
      await db`delete from "user" where email = ${email} or id like 'shotview-%'`
      for (const [code, name] of [
        ['SHOTVIEW', 'Java House'],
        ['SHOTOPEN', 'Kenya Cafe'],
      ] as const) {
        await db`insert into contests (code, partner_name, prize, country, city, first_day,
          last_day, winners_per_day, claim_days, terms)
          values (${code}, ${name}, 'A voucher for two', 'KE', 'Nairobi',
          (now() at time zone 'Africa/Nairobi')::date - 1,
          (now() at time zone 'Africa/Nairobi')::date + 30, 1, 14, 'Entry is free.')`
      }
      // two members ahead of the player, so the board and the place show
      const [contest] = await db`select id from contests where code = 'SHOTVIEW'`
      const [round] = await db`select id, entry_ids from rounds
        where date = (now() at time zone 'Africa/Nairobi')::date`
      for (const [id, nick, total] of [
        ['shotview-1', 'Amina', 4200],
        ['shotview-2', 'Wanjiru the Quick', 3100],
      ] as const) {
        await db`insert into "user" (id, name, nickname, email, email_verified)
          values (${id}, ${nick}, ${nick}, ${id + '@example.com'}, true)`
        await db`insert into contest_members (contest_id, user_id, created_at)
          values (${contest!.id}, ${id}, now() - interval '2 days')`
        const [play] = await db`insert into plays (user_id, round_id, mode, started_at,
          finished_at, total, client_date)
          values (${id}, ${round!.id}, 'daily', now() - interval '1 minute', now(), ${total},
          (now() at time zone 'Africa/Nairobi')::date) returning id`
        await db`insert into guesses (play_id, user_id, entry_id, idx, shown_at, guessed_at,
          points, hinted)
          values (${play!.id}, ${id}, ${round!.entry_ids[0]}, 0, now(), now(), ${total}, false)`
      }
    } finally {
      await db.end()
    }

    await page.goto('/stats')
    await page.getByRole('button', { name: 'Sign in to keep a streak' }).click()
    await sheet(page).getByLabel('Email').fill(email)
    await sheet(page).getByRole('button', { name: 'Send me a sign-in link' }).click()
    await expect(sheet(page).getByRole('status')).toHaveText('Check your email for the link.')
    const mail = await request.get(`/api/test/mail?to=${email}`)
    const { text } = (await mail.json()) as { text: string }
    await page.goto(text.match(/https?:\/\/\S+/)![0])
    const joined = postgres(process.env.DATABASE_URL!, { max: 1 })
    try {
      await joined`insert into contest_members (contest_id, user_id, created_at)
        select c.id, u.id, now() - interval '2 days' from contests c, "user" u
        where c.code = 'SHOTVIEW' and u.email = ${email}`
    } finally {
      await joined.end()
    }

    const hint = page.getByRole('button', { name: 'Hint', exact: true })
    await page.goto('/play')
    await expect(page.getByTestId('entry-name')).not.toBeEmpty()
    await hint.click()
    await expect(page.getByTestId('hint')).toBeVisible()
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
    await hint.click()
    await expect(page.getByRole('dialog', { name: 'This hint counts 0' })).toBeVisible()
    await shoot(page, testInfo, 'hint-warning')
    await page.getByRole('button', { name: 'Not now' }).click()
    for (let i = 1; i < 5; i++) {
      await dropPin(page)
      await lockButton(page).click()
      await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
    }
    await expect(page.getByTestId('results-contest')).toHaveText('Java House contest: place 3')
    await shoot(page, testInfo, 'results-contest-place')

    await page.getByRole('button', { name: 'Done' }).click()
    await page.getByRole('button', { name: 'Contests' }).click()
    await expect(page.getByRole('heading', { name: 'Kenya Cafe' })).toBeVisible()
    await expect(page.getByText(/your place: 3/)).toBeVisible()
    // screen: /contests
    await shoot(page, testInfo, 'contests')
  })
})
