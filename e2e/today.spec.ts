import { expect, test, type Locator, type Page } from '@playwright/test'

async function open(page: Page) {
  await page.goto('/')
  // the canvas is drawn by an effect, so React has taken over the page
  await expect(page.locator('.globe canvas')).toBeVisible()
  // the globe and the card pop in (card 9B.2); boxes are measured once they have settled
  await expect(page.getByTestId('today-card')).toBeVisible()
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
}

const box = async (locator: Locator) => (await locator.boundingBox())!
const picture = (page: Page) =>
  page.locator('.globe canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL())

test('Today renders with its card and tabs where the layout puts them', async ({
  page,
  viewport,
}) => {
  await open(page)
  const heading = page.getByRole('heading', { level: 1 })
  const tabs = page.getByRole('navigation', { name: 'Main' })
  await expect(heading).toBeVisible()
  for (const name of ['Play today', 'Practice', 'Play friends', 'Go Plus', 'How to play'])
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  await expect(tabs.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page')

  const globe = await box(page.locator('.globe'))
  const card = await box(page.getByTestId('today-card'))
  const nav = await box(tabs)
  if (viewport!.width < 900) {
    expect(card.y).toBeGreaterThanOrEqual(globe.y + globe.height)
    expect(nav.y).toBeGreaterThanOrEqual(card.y + card.height)
  } else {
    expect(card.x).toBeGreaterThanOrEqual(globe.x + globe.width)
    expect(nav.y + nav.height).toBeLessThanOrEqual(card.y)
  }
  const sideways = await page.locator('main').evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(sideways).toBe(0)
})

test('the globe fits the hero', async ({ page }) => {
  await open(page)

  const hero = await box(page.getByTestId('hero'))
  const globe = await box(page.locator('.globe'))
  const canvas = await box(page.locator('.globe canvas'))
  expect(globe.width).toBeGreaterThan(180)
  expect(globe.height).toBeCloseTo(globe.width, 0)
  expect(canvas.width).toBeCloseTo(globe.width, 0)
  expect(canvas.height).toBeCloseTo(globe.height, 0)
  expect(globe.x).toBeGreaterThanOrEqual(hero.x)
  expect(globe.y).toBeGreaterThanOrEqual(hero.y)
  expect(globe.x + globe.width).toBeLessThanOrEqual(hero.x + hero.width)
  expect(globe.y + globe.height).toBeLessThanOrEqual(hero.y + hero.height)
})

test('the How to play sheet opens and closes', async ({ page }) => {
  await open(page)
  const sheet = page.getByRole('dialog', { name: 'How to play' })
  await expect(sheet).toBeHidden()

  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText('Right region:')).toBeVisible()

  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toBeHidden()
})

test('the tabs move between the views', async ({ page }) => {
  await open(page)
  const tabs = page.getByRole('navigation', { name: 'Main' })

  for (const name of ['Archive', 'Stats']) {
    await tabs.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await expect(tabs.getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
  }
  await tabs.getByRole('link', { name: 'Today' }).click()
  await expect(page.locator('.globe canvas')).toBeVisible()
})

test('the home globe turns by itself', async ({ page }) => {
  await open(page)
  const before = await picture(page)

  await expect.poll(() => picture(page)).not.toBe(before)
})

test('with reduced motion the globe stays still until it is dragged', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const before = await picture(page)
  await page.waitForTimeout(500) // nothing to wait for: the point is that nothing happens
  expect(await picture(page)).toBe(before)

  const globe = await box(page.locator('.globe'))
  const x = globe.x + globe.width / 2
  const y = globe.y + globe.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 80, y, { steps: 5 })
  await page.mouse.up()

  expect(await picture(page)).not.toBe(before)
})

test('stickers pop on the home globe, scatter on a hard flick and return', async ({ page }) => {
  await open(page)
  const stickers = page.getByTestId('sticker')
  await expect(stickers.first()).toBeAttached({ timeout: 15_000 })
  // only the text of a name tag, never an answer's place
  await expect(stickers.first()).toHaveText(/\?$/)

  const globe = await box(page.locator('.globe'))
  const x = globe.x + globe.width / 2
  const y = globe.y + globe.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  // held down, so the globe cannot settle while the check runs
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (i % 2 ? 60 : -60), y, { steps: 2 })
  await expect(stickers).toHaveCount(0)

  await page.mouse.up()
  await expect(stickers.first()).toBeAttached({ timeout: 20_000 })
})

test('with reduced motion there are no stickers', async ({ page }) => {
  // first the same page with motion: how long a sticker takes to appear
  const opened = Date.now()
  await open(page)
  await expect(page.getByTestId('sticker').first()).toBeAttached({ timeout: 15_000 })
  const tookMs = Date.now() - opened

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  // well past that time, so the check reaches the state where one would have appeared
  await page.waitForTimeout(Math.max(3000, tookMs * 2))

  await expect(page.getByTestId('sticker')).toHaveCount(0)
})

test('a map that does not load says so and can be tried again', async ({ page }) => {
  await page.route('**/map/*.json', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByText('The map did not load.')).toBeVisible()

  await page.unroute('**/map/*.json')
  await page.getByRole('button', { name: 'Try again' }).click()

  await expect(page.locator('.globe canvas')).toBeVisible()
  await expect(page.getByText('The map did not load.')).toBeHidden()
})

test('below the web layout, nothing on Today is wider than 560 px', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 900 })
  await open(page)

  for (const part of [page.locator('header'), page.getByTestId('hero')]) {
    const { x, width } = await box(part)
    expect(width).toBe(560)
    expect(x).toBe(70)
  }
  // the card keeps 16 px inside the same column
  const card = await box(page.getByTestId('today-card'))
  expect(card.width).toBe(528)
  expect(card.x).toBe(86)
})

test('on a 360 px phone the round heading and the date stay inside the card', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await open(page)
  await expect(page.getByTestId('round-date')).not.toHaveText(' ')

  // the longer heading shown on a day with no round, beside the widest date the app writes
  // ("Sept" in en-GB), is the widest case whatever day the test runs on
  await page
    .getByRole('heading', { level: 1 })
    .evaluate((h) => void (h.textContent = "Today's round"))
  await page.getByTestId('round-date').evaluate((d) => void (d.textContent = 'Wed 29 Sept'))
  const card = await box(page.getByTestId('today-card'))
  const heading = await box(page.getByRole('heading', { level: 1 }))
  const date = await box(page.getByTestId('round-date'))
  expect(heading.x + heading.width).toBeLessThanOrEqual(date.x)
  // the card's 20 px padding and 3 px border stay clear
  expect(date.x + date.width).toBeLessThanOrEqual(card.x + card.width - 23)
})

test('on a phone the sheet sits 10 px from each side', async ({ page, viewport }) => {
  test.skip(viewport!.width >= 900, 'the web layout centres the sheet')
  await open(page)
  await page.getByRole('button', { name: 'How to play' }).click()
  const sheet = page.getByRole('dialog', { name: 'How to play' })
  await expect(sheet).toBeVisible()

  // layout sizes, which the pop animation does not scale
  const side = await sheet.evaluate((el: HTMLElement) => [el.offsetLeft, el.offsetWidth])

  expect(side).toEqual([10, viewport!.width - 20])
})

test.describe('after local midnight', () => {
  // far from UTC, so a UTC-for-local mistake cannot pass on a UTC host
  test.use({ timezoneId: 'Pacific/Auckland' })

  test.afterEach(async ({ request }) => {
    await request.post('/api/test/clock', { data: { offsetMs: 0 } })
  })

  test('Today asks again when midnight passes with the page open', async ({ page, request }) => {
    const heading = page.getByRole('heading', { level: 1 })
    await page.clock.install()
    await open(page)
    await expect(heading).toHaveText(/^Round \d+$/)
    const number = Number((await heading.innerText()).replace('Round ', ''))

    const jump = await page.evaluate(() => {
      const d = new Date()
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 5).getTime() - d.getTime()
    })
    await request.post('/api/test/clock', { data: { offsetMs: jump } })
    await page.clock.fastForward(jump)

    await expect(heading).toHaveText(`Round ${number + 1}`)
  })

  test('Today shows the next round number, date and countdown', async ({ page, request }) => {
    const heading = page.getByRole('heading', { level: 1 })
    await open(page)
    await expect(heading).toHaveText(/^Round \d+$/)
    const number = Number((await heading.innerText()).replace('Round ', ''))
    const date = await page.getByTestId('round-date').innerText()
    await expect(page.getByTestId('countdown')).toHaveText(/^\d\d:\d\d:\d\d$/)

    // five minutes past the player's next midnight, on the page's clock and the server's
    const jump = await page.evaluate(() => {
      const d = new Date()
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 5).getTime() - d.getTime()
    })
    await request.post('/api/test/clock', { data: { offsetMs: jump } })
    await page.clock.install({ time: Date.now() + jump })
    await page.goto('/')

    await expect(heading).toHaveText(`Round ${number + 1}`)
    await expect(page.getByTestId('round-date')).not.toHaveText(date)
    await expect(page.getByTestId('countdown')).toHaveText(/^23:5\d:\d\d$/)
  })
})

test('the credits are on Today and in How to play', async ({ page }) => {
  await open(page)
  const credits = "Map data: Natural Earth, and OCHA for Kenya's counties."
  const footer = page.getByTestId('today-card').getByTestId('credits')
  await expect(footer).toContainText(credits)
  await expect(footer).toContainText('City data: GeoNames (CC BY 4.0).')
  await expect(footer).toContainText('Facts: Wikipedia (CC BY-SA 4.0).')

  await page.getByRole('button', { name: 'How to play' }).click()
  const sheet = page.getByRole('dialog', { name: 'How to play' })
  await expect(sheet.getByTestId('credits')).toContainText(credits)
})

test('Practice and Play friends each fit on one line on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  for (const name of ['Practice', 'Play friends']) {
    const lines = await page.getByRole('button', { name }).evaluate((button) => {
      const text = document.createRange()
      text.selectNodeContents(button)
      return new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size
    })
    expect(lines, name).toBe(1)
  }
})
