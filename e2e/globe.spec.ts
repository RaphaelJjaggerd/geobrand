import { expect, test, type Page } from '@playwright/test'

import type {} from '../src/features/dev/GlobeDemo' // the window.__globe test hook

// where the map starts (map-view.ts)
const start = { lat: 20, lon: 15 }

async function open(page: Page) {
  await page.goto('/dev/globe')
  await expect(page.getByRole('button', { name: 'Reset' })).toBeEnabled()
  return (await page.locator('.globe').boundingBox())!
}

async function tapped(page: Page) {
  await expect(page.getByTestId('tapped')).not.toBeEmpty()
  const [lat, lon] = (await page.getByTestId('tapped').innerText()).split(',').map(Number)
  return { lat: lat!, lon: lon! }
}

function within1Degree(got: { lat: number; lon: number }, want: { lat: number; lon: number }) {
  expect(Math.abs(got.lat - want.lat)).toBeLessThan(1)
  expect(Math.abs(got.lon - want.lon)).toBeLessThan(1)
}

test('a tap in the middle of the globe returns the centre', async ({ page }) => {
  const box = await open(page)

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)

  within1Degree(await tapped(page), start)
})

test('a tap on a known place returns its position', async ({ page }) => {
  await open(page)
  const lagos = { lat: 6.5, lon: 3.4 }
  const [x, y] = (await page.evaluate((p) => window.__globe!.locate(p.lat, p.lon), lagos))!

  await page.mouse.click(x, y)

  within1Degree(await tapped(page), lagos)
})

test('zooming out goes below the fit size', async ({ page }) => {
  await open(page)

  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Zoom out' }).click()

  expect(await page.evaluate(() => window.__globe!.zoom())).toBeCloseTo(0.35)
})

test('switching to flat keeps the centre', async ({ page }) => {
  const box = await open(page)
  // zoomed in, so the flat map is larger than the box and is not held in its middle
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom in' }).click()

  await page.getByRole('button', { name: 'Flat' }).click()

  const at = await page.evaluate((p) => window.__globe!.place(p.lat, p.lon), start)
  expect(Math.abs(at.x - box.width / 2)).toBeLessThan(2)
  expect(Math.abs(at.y - box.height / 2)).toBeLessThan(2)
})

test('a globe that is not quick is not usable until its regions are in', async ({ page }) => {
  // hold the regions file back, so a globe made on the outlines alone would be usable first
  await page.route('**/map/regions.*.json', async (route) => {
    await new Promise((done) => setTimeout(done, 1500))
    await route.continue()
  })

  await open(page)

  // Atlanta is a region of Georgia, United States: only the regions file can answer
  const region = await page.evaluate(() => window.__geo!.hit(33.75, -84.39)?.r)
  expect(region).toBe('Georgia')
})
