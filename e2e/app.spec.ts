import { expect, test } from '@playwright/test'

test('health answers', async ({ request }) => {
  const res = await request.get('/api/health')

  expect(res.status()).toBe(200)
})

test('two visits, one guest', async ({ page }) => {
  let signIns = 0
  page.on('request', (r) => {
    if (r.url().includes('/api/auth/sign-in/anonymous')) signIns++
  })

  const signedIn = page.waitForResponse((r) => r.url().includes('/api/auth/sign-in/anonymous'))
  await page.goto('/')
  await signedIn

  const checked = page.waitForResponse((r) => r.url().includes('/api/auth/get-session'))
  await page.reload()
  await checked
  await page.waitForLoadState('networkidle')

  expect(signIns).toBe(1)
})
