import type { Page } from '@playwright/test'

import type {} from '../src/features/admin/EntryEditor' // the window.__picker test hook

export type Place = { lat: number; lon: number }

// inland Iceland, away from the coast
export const iceland = { lat: 64.8, lon: -18.8 }

// taps the picker's map at a place, on the flat map where Iceland is in view
export async function tapPlace(page: Page, place: Place, also?: Place) {
  await page.waitForFunction(() => window.__picker !== undefined)
  await page.evaluate(() => window.__picker!.setMode('flat'))
  // with a second place, show both at once (no glide)
  if (also) await page.evaluate((p) => window.__picker!.fit(p.a, p.b, 0), { a: place, b: also })
  await page.locator('.globe').scrollIntoViewIfNeeded()
  const [x, y] = (await page.evaluate((p) => window.__picker!.locate(p.lat, p.lon), place))!
  await page.mouse.click(x, y)
}

export async function fillEntry(page: Page, name: string) {
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Label').fill('Dairy')
  await page.getByLabel('Tier').selectOption('3')
  await page.getByLabel('Year').fill('1990')
  await page.getByLabel('City', { exact: true }).fill('Selfoss')
}
