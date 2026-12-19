import { expect, test, type Page } from '@playwright/test'

// Frame times of the start screen's globe while it auto-spins and is dragged (card 9B.1).
// Needs Chromium: the 4x CPU slow-down is the phone stand-in and goes through the DevTools protocol.

async function frameTimes(page: Page, throttle: number) {
  const cdp = await page.context().newCDPSession(page)
  await page.goto('/')
  await expect(page.locator('.globe canvas')).toBeVisible()
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })
  await page.waitForTimeout(1500 * throttle) // let the first draws and the entrance settle, throttled like the recording
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[] }
    w.__frames = []
    let last = performance.now()
    const tick = (now: number) => {
      w.__frames.push(now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  // a hash of a 48x48 patch at the canvas centre: cheap enough not to add a long frame to the recording
  const pixels = () =>
    page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.globe canvas')!
      const d = c.getContext('2d')!.getImageData(c.width / 2 - 24, c.height / 2 - 24, 48, 48).data
      let h = 0
      for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]!) | 0
      return h
    })
  const atStart = await pixels()
  await page.waitForTimeout(2500) // auto-spin
  const afterSpin = await pixels()
  // a perf figure from a globe that is not drawing means nothing: the spin must have turned it
  expect(afterSpin === atStart, 'the globe did not turn while auto-spinning').toBe(false)
  const box = (await page.locator('.globe canvas').boundingBox())!
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  const held = await pixels() // the spin pauses while held, so only the drag can change it from here
  const started = Date.now()
  for (let i = 0; Date.now() - started < 2500; i++) {
    await page.mouse.move(cx + Math.sin(i / 8) * 90, cy + Math.cos(i / 11) * 40)
  }
  const dragged = await pixels()
  await page.mouse.up()
  expect(dragged === held, 'the drag did not move the globe').toBe(false)
  const frames = await page.evaluate(() => (window as unknown as { __frames: number[] }).__frames)
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  const sorted = [...frames].sort((a, b) => a - b)
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
  const stats = { n: sorted.length, median: at(0.5), p95: at(0.95) }
  console.log(`globe frames x${throttle}: ${JSON.stringify(stats)}`)
  return stats
}

test('the globe spins and drags at a smooth frame rate', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name !== 'web', 'web profile only')
  const s = await frameTimes(page, 1)
  expect(s.median).toBeLessThanOrEqual(17)
})

test('the globe stays smooth with the CPU slowed 4x', async ({ page, browserName }, info) => {
  test.skip(
    browserName !== 'chromium' || info.project.name !== 'phone',
    'phone profile only: 4x is the phone stand-in',
  )
  const s = await frameTimes(page, 4)
  expect(s.median).toBeLessThanOrEqual(34) // two 60 Hz frames
  expect(s.p95).toBeLessThanOrEqual(51) // three
})
