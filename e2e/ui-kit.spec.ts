import { expect, test, type Page } from '@playwright/test'

async function open(page: Page) {
  await page.goto('/dev/ui')
  // enabled once React has taken over the page
  await expect(page.getByRole('button', { name: 'Open sheet' })).toBeEnabled()
}

// how far anything reaches past the right edge of the box that holds it
const sideways = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth)

test('the gallery renders every component with no sideways scroll', async ({ page }) => {
  await open(page)

  const components = [
    page.getByRole('button', { name: 'Lock it in' }),
    page.getByRole('button', { name: 'How to play' }),
    page.getByText('7 days free'),
    page.getByTestId('panel'),
    page.getByRole('button', { name: /Round 141/ }),
    page.getByText('Day streak'),
    page.getByRole('list', { name: 'Progress' }),
    page.getByRole('timer').first(),
    page.getByRole('navigation', { name: 'Main' }),
    page.locator('.globe canvas').first(),
  ]
  for (const component of components) await expect(component).toBeVisible()
  expect(await sideways(page, 'html')).toBe(0)

  await page.getByRole('button', { name: 'Show toast' }).click()
  await expect(page.getByRole('status').getByText('Copied to the clipboard')).toBeVisible()
  expect(await sideways(page, 'html')).toBe(0)

  await page.getByRole('button', { name: 'Open sheet' }).click()
  await expect(page.getByRole('dialog', { name: 'Report this answer' })).toBeVisible()
  expect(await sideways(page, 'dialog')).toBe(0)
  expect(await sideways(page, 'html')).toBe(0)
})

test('a sheet takes the focus, closes on Escape and gives the focus back', async ({ page }) => {
  await open(page)
  const opener = page.getByRole('button', { name: 'Open sheet' })
  const sheet = page.getByRole('dialog', { name: 'Report this answer' })

  await opener.click()
  await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Escape')

  await expect(sheet).toBeHidden()
  await expect(opener).toBeFocused()

  // and opens again, so the page heard that it closed
  await opener.click()
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toBeHidden()
})

test('the app serves its own font', async ({ page }) => {
  await open(page)

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].some(
      (font) => font.family.includes('Bricolage') && font.status === 'loaded',
    )
  })

  expect(loaded).toBe(true)
})
