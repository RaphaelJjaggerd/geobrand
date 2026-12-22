// Preview mode in the running app (PRD §3.15). The smoke database starts with the preview off;
// this spec turns it on and off again.
import { expect, test } from '@playwright/test'

import { contestFixture, nairobiDay } from '../tests/setup/contest-fixture'
import { dropPin, lockButton } from './pin'
import { setPreview } from './set-preview'
import { open, signInByLink } from './sign-in-by-link'

const fx = contestFixture(process.env.DATABASE_URL!)

test.afterEach(() => fx.remove())
test.afterAll(() => fx.end())

test('the landing page counts down to a go-live date, and shows no sign-up count', async ({
  page,
  request,
}, testInfo) => {
  // a sign-up count is set too: it takes the site live at that many accounts, and never shows
  const days = 3
  const at = new Date(Date.now() + days * 86_400_000 + 3_600_000).toISOString()
  try {
    await setPreview(request, true, { goLiveAt: null, goLiveSignups: 987_654 })
    await open(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Preview' })).toBeVisible()
    // without a date there is no countdown
    await expect(page.getByTestId('go-live-countdown')).toHaveCount(0)
    await expect(page.getByText('987,654')).toHaveCount(0)

    await setPreview(request, true, { goLiveAt: at })
    await open(page)
    await expect(page.getByTestId('go-live-countdown')).toHaveText(/^3 days \d+ h \d+ min$/)
    await expect(page.locator('body')).not.toContainText('987654')
    await expect(page.locator('body')).not.toContainText('987,654')
    await page.screenshot({ path: `Logs/screens/${testInfo.project.name}-landing-countdown.png` })
  } finally {
    await setPreview(request, false, { goLiveAt: null, goLiveSignups: null })
  }
})

test('a guest gets the landing page, and plays after signing up', async ({
  page,
  request,
}, testInfo) => {
  await fx.contest({
    code: 'E2ELAND',
    partnerName: 'Landing Cafe',
    prize: 'A cake',
    firstDay: nairobiDay(-1),
    lastDay: nairobiDay(30),
    winnersPerDay: 1,
    terms: 'Free.',
  })
  await setPreview(request, true)
  try {
    await open(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Preview' })).toBeVisible()
    await expect(page.getByTestId('today-card')).toHaveCount(0)

    // a running contest is listed and links to its page
    await expect(page.getByRole('link', { name: /Landing Cafe/ })).toHaveAttribute(
      'href',
      '/challenge/E2ELAND',
    )

    // a round asked for by its address sends a guest to the landing page
    await page.goto('/play')
    await expect(page).toHaveURL('/')

    await open(page)
    await page.getByRole('button', { name: 'Join the waitlist' }).click()
    await signInByLink(page, request, `preview-${testInfo.project.name}-${Date.now()}@example.com`)

    await page.getByRole('button', { name: 'Play today' }).click()
    await expect(lockButton(page)).toBeVisible()
  } finally {
    await setPreview(request, false)
  }
})

test('the landing card sits beside the globe on the web, and under it on the phone', async ({
  page,
  request,
}, testInfo) => {
  await setPreview(request, true)
  try {
    await open(page)
    const card = page.getByTestId('landing-card')
    await expect(card).toBeVisible()
    // measure after the entrance (scale 0.6 to 1) has ended, or the boxes sit off their final place
    const globeBox = page.getByTestId('hero').locator('.globe')
    for (const el of [globeBox, card]) {
      await el.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)))
    }
    const globe = await globeBox.boundingBox()
    const box = await card.boundingBox()
    const view = page.viewportSize()!
    expect(globe && box).toBeTruthy()
    if (testInfo.project.name === 'web') {
      expect(box!.x).toBeGreaterThan(globe!.x + globe!.width)
      for (const b of [globe!, box!]) {
        const centre = b.y + b.height / 2
        expect(centre).toBeGreaterThan(view.height / 3)
        expect(centre).toBeLessThan((view.height * 2) / 3)
      }
    } else {
      expect(box!.y).toBeGreaterThanOrEqual(globe!.y + globe!.height - 1)
    }
    await page.screenshot({ path: `Logs/screens/${testInfo.project.name}-landing-layout.png` })
  } finally {
    await setPreview(request, false)
  }
})

test('the landing globe pops name tags, and none under reduced motion', async ({
  page,
  request,
}) => {
  await setPreview(request, true)
  try {
    const opened = Date.now()
    await open(page)
    await expect(page.getByTestId('landing-card')).toBeVisible()
    const stickers = page.getByTestId('sticker')
    await expect(stickers.first()).toBeAttached({ timeout: 15_000 })
    const tookMs = Date.now() - opened
    // name tags as on Today: text ending in "?", never a logo
    await expect(stickers.first()).toHaveText(/\?$/)
    await expect(page.getByTestId('stickers').locator('img')).toHaveCount(0)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page)
    await expect(page.getByTestId('landing-card')).toBeVisible()
    // wait well past the time a sticker took to appear above, so the check reaches the state where one would
    await page.waitForTimeout(Math.max(6000, tookMs * 2))
    await expect(stickers).toHaveCount(0)
  } finally {
    await setPreview(request, false)
  }
})

test('a new account gets one game, then the waitlist screen, today and the next day', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(90_000)
  const name = testInfo.project.name
  // after the card's entrance has ended, so the shot shows it in place
  const shot = async (screen: string) => {
    await page
      .getByTestId('today-card')
      .evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)))
    await page.screenshot({ path: `Logs/screens/${name}-${screen}.png` })
  }
  // midnight in Kenya, so the day there is one later than in UTC; far enough ahead never to pass
  const goLiveAt = '2099-12-31T21:00:00.000Z'
  await setPreview(request, true, { goLiveAt })
  try {
    await open(page)
    // the landing page says what joining gives, and when the game opens
    await expect(page.getByText('you get one game now')).toBeVisible()
    await expect(page.getByText('opens to everyone on 1 January 2100.')).toBeVisible()
    await page.getByRole('button', { name: 'Join the waitlist' }).click()
    await signInByLink(page, request, `waitlist-${name}-${Date.now()}@example.com`)

    // before the game: the other modes are locked, and say until when
    const card = page.getByTestId('today-card')
    await expect(card).toBeVisible()
    await expect(page.getByTestId('locked')).toHaveText(
      'Practice, Archive and Places open at launch.',
    )
    await expect(page.getByRole('button', { name: 'Practice', exact: true })).toHaveCount(0)
    await shot('waitlist-today')
    for (const path of ['/practice', '/places', '/archive']) {
      await page.goto(path)
      await expect(page.getByTestId('locked')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Back to Today' })).toBeVisible()
    }
    await page.screenshot({ path: `Logs/screens/${name}-waitlist-locked.png` })
    // a past round asked for by its address leads to the locked Archive
    await page.goto(`/play?date=${nairobiDay(-1)}`)
    await expect(page).toHaveURL('/archive')
    await expect(page.getByTestId('locked')).toBeVisible()

    await open(page)
    await page.getByRole('button', { name: 'Play today' }).click()
    for (let i = 0; i < 5; i++) {
      await dropPin(page)
      await lockButton(page).click()
      await page.getByRole('button', { name: i < 4 ? 'Next' : 'See results' }).click()
    }
    await expect(page.getByTestId('results-total')).toBeVisible()

    const waitlist = page.getByRole('heading', { name: "You're on the waitlist" })
    await open(page)
    await expect(waitlist).toBeVisible()
    await expect(page.getByRole('button', { name: /Play today|today's result/ })).toHaveCount(0)
    await shot('waitlist-done')
    // the address of the round leads back to it
    await page.goto('/play')
    await expect(page).toHaveURL('/')
    await expect(waitlist).toBeVisible()

    // the next day, on the browser's clock and the server's
    const day = 86_400_000
    await request.post('/api/test/clock', { data: { offsetMs: day } })
    await page.clock.install({ time: new Date(Date.now() + day) })
    await open(page)
    await expect(waitlist).toBeVisible()
    await page.goto('/play')
    await expect(page).toHaveURL('/')
    await expect(waitlist).toBeVisible()
  } finally {
    await request.post('/api/test/clock', { data: { offsetMs: 0 } })
    await setPreview(request, false, { goLiveAt: null })
  }
})
