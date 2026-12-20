import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { signInAsOwner } from './sign-in-as-owner'

test('the owner opens Analytics and sees each list', async ({ page, request }, testInfo) => {
  await signInAsOwner(page, request)

  await page.getByRole('link', { name: 'Analytics' }).click()

  await expect(page).toHaveURL(/\/admin\/analytics(\?mode=daily)?$/)
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible()
  for (const name of [
    'Coming back',
    'Entries most players get right',
    'Entries most players get wrong',
    'Countries whose entries players know best',
    'Easiest rounds',
    'Hardest rounds',
    'Where players are from',
  ]) {
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await expect(page.getByText('Day 1 return')).toBeVisible()
  await expect(page.getByText('Day 7 return')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('admin-analytics.png'), fullPage: true })
})

test('Analytics reads daily plays by default and changes with the mode switch', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    // the phone and web runs share the database: clear the rows an earlier run left
    await db`delete from plays where client_date = '2001-01-01'`
    const [owner] = await db`select id from "user" where email = 'owner@example.com'`
    // one play of each mode, each from its own country, so a list tells the modes apart
    for (const [mode, country] of [
      ['daily', 'IS'],
      ['practice', 'NZ'],
      ['places', 'FJ'],
    ] as const) {
      await db`
        insert into plays (user_id, mode, started_at, client_date, ip_country)
        values (${owner!.id}, ${mode}, now(), '2001-01-01', ${country})`
    }
  } finally {
    await db.end()
  }

  await page.getByRole('link', { name: 'Analytics' }).click()
  // other specs leave plays of their own: look only at the list of where players are from
  const countries = page.locator('section', { hasText: 'Where players are from' }).getByRole('row')
  await expect(page.getByText('Every figure below counts daily plays only.')).toBeVisible()
  await expect(countries.filter({ hasText: 'Iceland' })).toHaveCount(1)
  await expect(countries.filter({ hasText: 'New Zealand' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Practice' }).click()
  await expect(page).toHaveURL(/mode=practice/)
  await expect(page.getByText('Every figure below counts practice plays only.')).toBeVisible()
  await expect(countries.filter({ hasText: 'New Zealand' })).toHaveCount(1)
  await expect(countries.filter({ hasText: 'Iceland' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Places' }).click()
  await expect(countries.filter({ hasText: 'Fiji' })).toHaveCount(1)
  await expect(countries.filter({ hasText: 'New Zealand' })).toHaveCount(0)
})
