// AdSense site verification (10B.1): the meta tag and ads.txt, and no ad script before launch.
// Both must reach a signed-out visitor with the preview on and off: Google's crawler is one.
import { expect, test } from '@playwright/test'

import { setPreview } from './set-preview'

for (const preview of [true, false]) {
  test(`the publisher tag and ads.txt are there and no ad script loads (preview ${preview ? 'on' : 'off'})`, async ({
    page,
    request,
  }) => {
    try {
      await setPreview(request, preview)
      const asked: string[] = []
      page.on('request', (r) => asked.push(r.url()))
      for (const path of ['/', '/privacy']) {
        await page.goto(path)
        await expect(page.locator('head meta[name="google-adsense-account"]')).toHaveAttribute(
          'content',
          'ca-pub-2122729043211307',
        )
      }
      expect(asked.filter((u) => u.includes('googlesyndication'))).toEqual([])

      const res = await request.get('/ads.txt')
      expect(res.status()).toBe(200)
      expect(res.headers()['content-type']).toMatch(/^text\/plain/)
      expect(await res.text()).toBe('google.com, pub-2122729043211307, DIRECT, f08c47fec0942fa0')
    } finally {
      await setPreview(request, false)
    }
  })
}
