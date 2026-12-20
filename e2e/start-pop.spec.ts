import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { setPreview } from './set-preview'

// The start screen's order and entrance (card 9B.2), on both screens a visitor can land on:
// Today (`/` for an account or a guest with the preview off) and the preview landing page
// (`/` for a guest while the preview is on). The slow network and the 4x CPU slow-down go
// through the DevTools protocol, so those cases are Chromium only.

const screens = [
  { name: 'today', card: 'today-card', preview: false },
  { name: 'landing', card: 'landing-card', preview: true },
] as const

type Seen = {
  card?: number
  // the first frame the globe was visible, and whether its pop was already running then
  globeShown?: { at: number; popping: boolean }
}

// Watches every frame: when the card is first visible and how the globe first appears.
async function watch(page: Page, cardId: string) {
  await page.addInitScript((id) => {
    const w = window as unknown as { __seen: Seen }
    w.__seen = {}
    const look = () => {
      const now = performance.now()
      const card = document.querySelector(`[data-testid="${id}"]`)
      if (w.__seen.card === undefined && card && getComputedStyle(card).visibility !== 'hidden')
        w.__seen.card = now
      const globe = document.querySelector('.globe')
      if (
        w.__seen.globeShown === undefined &&
        globe &&
        getComputedStyle(globe).visibility !== 'hidden'
      )
        w.__seen.globeShown = {
          at: now,
          popping: globe.getAnimations().some((a) => (a as CSSAnimation).animationName === 'grow'),
        }
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }, cardId)
}

async function slow(page: Page) {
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
}

async function withScreen(request: APIRequestContext, preview: boolean, body: () => Promise<void>) {
  if (preview) await setPreview(request, true)
  try {
    await body()
  } finally {
    if (preview) await setPreview(request, false)
  }
}

for (const screen of screens) {
  test.describe(screen.name, () => {
    test('on a slow phone the globe is drawn before any card shows', async ({
      page,
      request,
      browserName,
    }, info) => {
      test.skip(browserName !== 'chromium', 'Chromium only: DevTools throttling')
      await withScreen(request, screen.preview, async () => {
        await watch(page, screen.card)
        await slow(page)
        await page.goto('/')
        await expect(page.getByTestId(screen.card)).toBeVisible({ timeout: 60_000 })
        await expect(page.locator('.globe canvas')).toBeVisible({ timeout: 60_000 })
        await page.waitForTimeout(300) // the frame watcher sees the card
        const { seen, drawn } = await page.evaluate(() => ({
          seen: (window as unknown as { __seen: Seen }).__seen,
          // the page sets this mark when the globe is drawn
          drawn: performance.getEntriesByName('globe-drawn').at(0)?.startTime,
        }))
        console.log(
          `${screen.name} (${info.project.name}): globe drawn at ${drawn?.toFixed(0)} ms, card shown at ${seen.card?.toFixed(0)} ms`,
        )
        expect(drawn, 'the globe was never marked drawn').toBeDefined()
        expect(seen.card, 'the card was never shown').toBeDefined()
        expect(seen.card!, 'a card showed before the globe was drawn').toBeGreaterThanOrEqual(
          drawn!,
        )
        // 9B.2 made the card wait for the globe, which waited for the whole map: 8.5 s at this speed
        expect(seen.card!, 'the card showed later than 3 s').toBeLessThan(3000)
      })
    })

    test('the globe is never seen drawn but not yet popping', async ({
      page,
      request,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'Chromium only: DevTools throttling')
      await withScreen(request, screen.preview, async () => {
        await watch(page, screen.card)
        // at 4x CPU a flicker lasts tens of milliseconds, so a frame watcher cannot miss it
        await page
          .context()
          .newCDPSession(page)
          .then((cdp) => cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }))
        await page.goto('/')
        await expect(page.getByTestId(screen.card)).toBeVisible()
        await page.waitForTimeout(300)
        const seen = await page.evaluate(() => (window as unknown as { __seen: Seen }).__seen)
        expect(seen.globeShown, 'the globe was never shown').toBeDefined()
        expect(
          seen.globeShown!.popping,
          'the globe was visible in a frame where its pop was not running',
        ).toBe(true)
      })
    })

    test('the globe and the card pop: past full size, then back, in under 400 ms', async ({
      page,
      request,
    }) => {
      await withScreen(request, screen.preview, async () => {
        await page.goto('/')
        const card = page.getByTestId(screen.card)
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
    })

    test('with reduced motion the globe and the card do not pop', async ({ page, request }) => {
      await withScreen(request, screen.preview, async () => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/')
        await expect(page.getByTestId(screen.card)).toBeVisible()
        await expect(page.locator('.globe canvas')).toBeVisible()
        for (const sel of ['.globe', `[data-testid="${screen.card}"]`])
          expect(
            await page.locator(sel).evaluate((n) => getComputedStyle(n).animationName),
            sel,
          ).toBe('none')
      })
    })
  })
}
