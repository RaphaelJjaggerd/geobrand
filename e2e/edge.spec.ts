// What the app sends to Cloudflare (PRD §3.13, card 10.1): built files and the map are
// cached for a year, and no page or server call is marked cacheable.
import { expect, test } from '@playwright/test'

import { edgeSecret } from '../playwright.config'
import { setFlag } from './set-flag'
import { signInAsOwner } from './sign-in-as-owner'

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

// The country comes from CF-IPCountry only on a request the edge marked with the secret: the
// first server has no DEV_IP_COUNTRY, and the Plus page offers Paystack to players in Kenya only.
test('the Plus page reads the country header from the edge and not from a forged one', async ({
  page,
  request,
  browser,
}, testInfo) => {
  const seenBy = async (headers: Record<string, string>) => {
    const context = await browser.newContext({ ...testInfo.project.use, extraHTTPHeaders: headers })
    try {
      const view = await context.newPage()
      await view.goto('/plus')
      await expect(view.getByText(/You pay on (Paystack|Stripe)’s secure page\./)).toBeVisible()
      return {
        paystack: await view.getByText('You pay on Paystack’s secure page.').count(),
        stripe: await view.getByText('You pay on Stripe’s secure page.').count(),
      }
    } finally {
      await context.close()
    }
  }

  await signInAsOwner(page, request)
  try {
    await setFlag(page, 'Paystack', true)
    expect(await seenBy({ 'cf-ipcountry': 'KE', 'x-edge-secret': edgeSecret })).toEqual({
      paystack: 1,
      stripe: 0,
    })
    // sent straight to the origin: no secret, or a wrong one
    expect(await seenBy({ 'cf-ipcountry': 'KE' })).toEqual({ paystack: 0, stripe: 1 })
    expect(
      await seenBy({ 'cf-ipcountry': 'KE', 'x-edge-secret': edgeSecret.slice(0, -1) + 'x' }),
    ).toEqual({ paystack: 0, stripe: 1 })
    expect(await seenBy({ 'cf-ipcountry': 'KE', 'x-edge-secret': 'guess' })).toEqual({
      paystack: 0,
      stripe: 1,
    })
  } finally {
    await setFlag(page, 'Paystack', false)
  }
})
