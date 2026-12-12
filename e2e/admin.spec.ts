import { expect, test } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'

const owner = 'owner@example.com'

test('every admin nav link is inside the viewport', async ({ page, request }, testInfo) => {
  await signInAsOwner(page, request)
  const links = page.getByRole('navigation', { name: 'Admin screens' }).getByRole('link')
  await expect(links).toHaveCount(11)

  for (const link of await links.all()) {
    await expect(link).toBeInViewport({ ratio: 1 })
  }
  await page.screenshot({ path: testInfo.outputPath('admin-nav.png') })
})

test('the owner signs in with the magic link and sees the admin pages', async ({
  page,
  request,
}) => {
  await page.goto('/admin/sign-in')
  await page.getByLabel('Email').fill(owner)
  await page.getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(page.getByRole('status')).toHaveText('Check your email for the link.')

  const mail = await request.get(`/api/test/mail?to=${owner}`)
  const { text } = (await mail.json()) as { text: string }
  await page.goto(text.match(/https?:\/\/\S+/)![0])

  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
  await page.getByRole('link', { name: 'Audit log' }).click()
  await expect(page).toHaveURL(/\/admin\/audit$/)
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible()
})

test('a visitor who is not an admin gets no admin page', async ({ page }) => {
  // a guest signs in on the first page of the app, so this visitor has a session
  const guest = page.waitForResponse((r) => r.url().includes('/api/auth/sign-in/anonymous'))
  await page.goto('/')
  await guest

  for (const path of ['/admin', '/admin/audit']) {
    const response = await page.goto(path)

    expect(response?.status(), path).toBe(404)
    await expect(page.getByRole('heading', { name: /Overview|Audit log/ })).toHaveCount(0)
  }
})

test('the sign-in page is open to anyone', async ({ page }) => {
  const response = await page.goto('/admin/sign-in')

  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Admin sign-in' })).toBeVisible()
})
