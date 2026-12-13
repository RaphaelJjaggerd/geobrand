import { expect, test } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'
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

// PRD §3.9, §3.12 (card 8.2a): a text saved in Admin Settings shows on the page without a restart.
test('a legal text and the contact address saved in Admin Settings show on the pages', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  await page.goto('/admin/settings')
  const contact = `owner${Date.now()}@example.com`
  const save = (address: string, privacy: string) =>
    expect(async () => {
      await page.getByLabel('Contact address').fill(address)
      await page.getByLabel('Privacy text').fill(privacy)
      await page.getByRole('button', { name: 'Save settings' }).click()
      await expect(page.getByRole('status')).toHaveText('Saved.', { timeout: 1000 })
    }).toPass()
  try {
    await save(contact, '## Our promise\n\nWe keep little. <b>x</b>\n\nWrite to {contact}.')

    await page.goto('/privacy')
    await expect(page.getByRole('heading', { level: 2, name: 'Our promise' })).toBeVisible()
    // markup is shown as characters, not drawn
    await expect(page.getByTestId('legal-text')).toContainText('<b>x</b>')
    for (const path of ['/privacy', '/terms', '/refunds']) {
      await page.goto(path)
      await expect(page.getByTestId('legal-text')).toContainText(contact)
    }
  } finally {
    // back to the draft and the placeholder, so the other tests see what they expect
    await page.goto('/admin/settings')
    await save('', '')
  }
})
