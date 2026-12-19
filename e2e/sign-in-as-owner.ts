import { expect, type APIRequestContext, type Page } from '@playwright/test'

const owner = 'owner@example.com'

/** Signs in at /admin/sign-in with the magic link read from the test-only mail route. */
export async function signInAsOwner(page: Page, request: APIRequestContext) {
  await page.goto('/admin/sign-in')
  // WebKit is slower to hydrate: a field filled before that is emptied again
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Email').fill(owner)
  await page.getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(page.getByRole('status')).toHaveText('Check your email for the link.')

  const mail = await request.get(`/api/test/mail?to=${owner}`)
  const { text } = (await mail.json()) as { text: string }
  await page.goto(text.match(/https?:\/\/\S+/)![0])
  await expect(page).toHaveURL(/\/admin$/)
}
