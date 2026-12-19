import { expect, test, type Page } from '@playwright/test'

// The start screen's order and entrance (card 9B.2). Chromium only: the slow network and the
// 4x CPU slow-down go through the DevTools protocol.

async function slowOpen(page: Page) {
  // watches every frame: when the globe's canvas first exists and when the card is first visible
  await page.addInitScript(() => {
    const w = window as unknown as { __seen: { canvas?: number; card?: number } }
    w.__seen = {}
    const look = () => {
      const now = performance.now()
      if (w.__seen.canvas === undefined && document.querySelector('.globe canvas'))
        w.__seen.canvas = now
      const card = document.querySelector('[data-testid="today-card"]')
      if (w.__seen.card === undefined && card && getComputedStyle(card).visibility !== 'hidden')
        w.__seen.card = now
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  // a slow phone connection: 1.6 Mbit/s down, 150 ms round trip
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.goto('/')
  await expect(page.getByTestId('today-card')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.globe canvas')).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(300) // the frame watcher sees the canvas
}

test('on a slow phone the globe is drawn before any card shows', async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName !== 'chromium', 'Chromium only: DevTools throttling')
  await slowOpen(page)
  const seen = await page.evaluate(
    () => (window as unknown as { __seen: { canvas?: number; card?: number } }).__seen,
  )
  console.log(
    `start screen (${info.project.name}): globe drawn at ${seen.canvas?.toFixed(0)} ms, card shown at ${seen.card?.toFixed(0)} ms`,
  )
  expect(seen.canvas, 'the globe was never drawn').toBeDefined()
  expect(seen.card, 'the card was never shown').toBeDefined()
  expect(seen.card!, 'a card showed before the globe was drawn').toBeGreaterThanOrEqual(
    seen.canvas!,
  )
})

test('the globe and the card pop: past full size, then back, in under 400 ms', async ({ page }) => {
  await page.goto('/')
  const card = page.getByTestId('today-card')
  await expect(card).toBeVisible()
  const globe = page.locator('.globe')
  for (const el of [globe, card]) {
    const pops = await el.evaluate((node) =>
      node
        .getAnimations()
        .filter((a) => (a as CSSAnimation).animationName === 'grow')
        .map((a) => ({
          ms: Number(a.effect!.getComputedTiming().duration),
          scales: (a.effect as KeyframeEffect).getKeyframes().map((k) => String(k.transform)),
        })),
    )
    expect(pops, 'no pop animation').toHaveLength(1)
    expect(pops[0]!.ms).toBeLessThan(400)
    // a keyframe above full size, and the last one back at it
    expect(pops[0]!.scales.some((t) => /scale\(1\.\d+\)/.test(t))).toBe(true)
    expect(pops[0]!.scales.at(-1)).toBe('none')
  }
})

test('with reduced motion the globe and the card do not pop', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByTestId('today-card')).toBeVisible()
  await expect(page.locator('.globe canvas')).toBeVisible()
  for (const sel of ['.globe', '[data-testid="today-card"]'])
    expect(await page.locator(sel).evaluate((n) => n.getAnimations().length), sel).toBe(0)
})
