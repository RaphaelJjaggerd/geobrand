import { expect, type APIRequestContext, type Page } from '@playwright/test'

/** Opens a page of the app and waits until React has taken it over. */
export async function open(page: Page, url = '/') {
  await page.goto(url)
  // the canvas is drawn by an effect, so React has taken over the page
  await expect(page.locator('.globe canvas')).toBeVisible()
}

export const sheet = (page: Page) => page.getByRole('dialog', { name: 'Save your progress' })

/**
 * From the open sheet: asks for a link, reads it from the test mail route and opens it. The link
 * lands on the page the sheet was opened from; `globe: false` is for a page with no globe.
 */
export async function signInByLink(
  page: Page,
  request: APIRequestContext,
  email: string,
  { globe = true } = {},
) {
  await sheet(page).getByLabel('Email').fill(email)
  await sheet(page).getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(sheet(page).getByRole('status')).toContainText('Check your email for the link.')
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  const link = text.match(/https?:\/\/\S+/)![0]
  if (globe) await open(page, link)
  else await page.goto(link)
}
