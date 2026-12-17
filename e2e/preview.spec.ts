// Preview mode in the running app (PRD §3.15). The smoke database starts with the preview off;
// this spec turns it on and off again.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { lockButton } from './pin'
import { setFlagAsOwner } from './set-flag'
import { open, signInByLink } from './sign-in-by-link'

test('a guest gets the landing page, and plays after signing up', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from contests where code = 'E2ELAND'`
    await db`insert into contests (code, partner_name, prize, country, city, first_day, last_day,
      winners_per_day, claim_days, terms)
      values ('E2ELAND', 'Landing Cafe', 'A cake', 'KE', 'Nairobi', current_date - 1,
      current_date + 30, 1, 14, 'Free.')`
  } finally {
    await db.end()
  }
  await setFlagAsOwner(browser, testInfo, 'Preview', true)
  try {
    await open(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Preview' })).toBeVisible()
    await expect(page.getByTestId('today-card')).toHaveCount(0)

    // a running contest is listed and links to its page
    await expect(page.getByRole('link', { name: /Landing Cafe/ })).toHaveAttribute(
      'href',
      '/contest/E2ELAND',
    )

    // a round asked for by its address sends a guest to the landing page
    await page.goto('/play')
    await expect(page).toHaveURL('/')

    await open(page)
    await page.getByRole('button', { name: 'Sign up or sign in' }).click()
    await signInByLink(page, request, `preview-${testInfo.project.name}-${Date.now()}@example.com`)

    await page.getByRole('button', { name: 'Play today' }).click()
    await expect(lockButton(page)).toBeVisible()
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Preview', false)
  }
})
