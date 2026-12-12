import { expect, test } from '@playwright/test'

import { open } from './sign-in-by-link'

// PRD §3.12: the footer links to the three legal pages, which render at phone and web.
for (const [link, path] of [
  ['Privacy', '/privacy'],
  ['Terms', '/terms'],
  ['Refunds', '/refunds'],
] as const) {
  test(`the footer link ${link} opens its page, which has its text and the credits`, async ({
    page,
  }) => {
    await open(page)
    await page.getByTestId('footer').getByRole('link', { name: link }).click()
    await expect(page).toHaveURL(path)
    await expect(page.getByRole('heading', { level: 1, name: link })).toBeVisible()
    await expect(page.getByTestId('legal-text')).toBeVisible()
    await expect(page.getByTestId('footer').getByTestId('credits')).toBeVisible()
    // the text stays inside its panel: no child is wider than the panel
    const overflows = await page
      .getByTestId('legal-text')
      .evaluate((el) => el.scrollWidth > el.clientWidth)
    expect(overflows).toBe(false)
  })
}
