// AdSense site verification (10B.1): the meta tag and ads.txt, and no ad script before launch.
import { expect, test } from '@playwright/test'

test('the publisher tag and ads.txt are there and no ad script loads', async ({
  page,
  request,
}) => {
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await page.goto('/')
  await expect(page.locator('.globe canvas')).toBeVisible()
  await expect(page.locator('head meta[name="google-adsense-account"]')).toHaveAttribute(
    'content',
    'ca-pub-2122729043211307',
  )
  expect(asked.filter((u) => u.includes('googlesyndication'))).toEqual([])

  const res = await request.get('/ads.txt')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toMatch(/^text\/plain/)
  expect(await res.text()).toBe('google.com, pub-2122729043211307, DIRECT, f08c47fec0942fa0')
})
