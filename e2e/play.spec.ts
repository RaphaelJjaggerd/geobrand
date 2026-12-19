import { expect, test, type Page } from '@playwright/test'

import { liveURL } from '../playwright.config'

const lockButton = (page: Page) => page.getByRole('button', { name: 'Lock it in' })

// the map arrives after the page; tap until the pin is down
async function dropPin(page: Page, at?: { x: number; y: number }) {
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  await expect(async () => {
    await page.locator('.globe').click({ position: at })
    await expect(lockButton(page)).toBeEnabled({ timeout: 500 })
  }).toPass()
}

test('a guest pins entry 1 and sees its reveal', async ({ page }) => {
  await page.goto('/play')
  await expect(lockButton(page)).toBeDisabled()
  await dropPin(page)
  await lockButton(page).click()

  await expect(page.getByTestId('status')).toHaveText(/Spot on!|Right region!|country/)
  await expect(page.getByTestId('points')).toHaveText(/^\+[\d,]+$/)
  await expect(page.getByText(/km away$/)).toBeVisible()
  await expect(page.getByRole('timer')).toBeHidden()

  // the answer is marked, and the map has framed it clear of the cards
  const answer = page.locator('.pin.answer').first()
  await expect(async () => {
    const pin = (await answer.boundingBox())!
    const card = (await page.getByTestId('entry-name').boundingBox())!
    const status = (await page.getByTestId('status').boundingBox())!
    expect(pin.y).toBeGreaterThan(card.y + card.height)
    expect(pin.y).toBeLessThan(status.y)
  }).toPass()
})

test('the top card and the bottom card are centred on the screen, before and after the pin', async ({
  page,
}) => {
  const centred = async () => {
    const view = page.viewportSize()!
    const top = (await page.getByTestId('cards-top').boundingBox())!
    const bottom = (await page.getByTestId('cards-bottom').boundingBox())!
    for (const card of [top, bottom]) {
      expect(Math.abs(card.x + card.width / 2 - view.width / 2)).toBeLessThanOrEqual(2)
    }
  }
  await page.goto('/play')
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  await centred()
  await dropPin(page)
  await lockButton(page).click()
  await expect(page.getByTestId('status')).toBeVisible()
  await centred()
})

test('the wheel zooms the map', async ({ page }) => {
  await page.goto('/play')
  const box = (await page.locator('.globe').boundingBox())!
  const middle = { x: box.width / 2, y: box.height / 2 }
  await dropPin(page, { x: middle.x + 40, y: middle.y })
  const pin = page.locator('.pin.guess')
  const before = (await pin.boundingBox())!

  await page.mouse.move(middle.x, middle.y)
  await page.mouse.wheel(0, -300)

  // the pin moves away from the globe's centre
  await expect
    .poll(async () => {
      const after = (await pin.boundingBox())!
      return Math.hypot(after.x - before.x, after.y - before.y)
    })
    .toBeGreaterThan(5)
})

test.describe('with the clocks moved', () => {
  test.afterEach(async ({ request }) => {
    await request.post('/api/test/clock', { data: { offsetMs: 0 } })
  })

  test('with no pin when time runs out, the reveal says so', async ({ page, request }) => {
    await page.clock.install()
    await page.goto('/play')
    await expect(page.getByRole('timer')).toBeVisible()

    const moved = await request.post('/api/test/clock', { data: { offsetMs: 31_000 } })
    expect(moved.status()).toBe(204)
    await page.clock.fastForward(31_000)

    await expect(page.getByTestId('status')).toHaveText('✗ Out of time')
    await expect(page.getByText('No pin')).toBeVisible()
    await page.clock.runFor(1000)
    await expect(page.getByTestId('points')).toHaveText('+0')
  })
})

test('the test clock moves only in test mode', async ({ request }) => {
  const inTestMode = await request.post('/api/test/clock', { data: { offsetMs: 0 } })
  const live = await request.post(`${liveURL}/api/test/clock`, { data: { offsetMs: 0 } })

  expect(inTestMode.status()).toBe(204)
  expect(live.status()).toBe(404)
})
