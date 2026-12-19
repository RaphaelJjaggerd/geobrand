// What the app sends to Cloudflare (PRD §3.13, card 10.1): built files and the map are
// cached for a year, and no page or server call is marked cacheable.
import { expect, test } from '@playwright/test'

const LONG = 'public, max-age=31536000, immutable'

test('built files and the map carry the year-long cache header', async ({ page, request }) => {
  const files: string[] = []
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (path.startsWith('/assets/') || path.startsWith('/map/')) files.push(path)
  })
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  expect(files.some((f) => f.startsWith('/assets/'))).toBe(true)
  expect(files.some((f) => f.startsWith('/map/'))).toBe(true)
  for (const file of new Set(files)) {
    expect((await request.get(file)).headers()['cache-control'], file).toBe(LONG)
  }
})

test('a page and the API are not marked cacheable', async ({ request }) => {
  for (const path of ['/', '/api/health']) {
    const header = (await request.get(path)).headers()['cache-control'] ?? ''
    expect(header, path).not.toMatch(/public|max-age/)
  }
})
