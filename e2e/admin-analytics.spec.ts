import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { signInAsOwner } from './sign-in-as-owner'

test('the owner opens Analytics and sees each list', async ({ page, request }, testInfo) => {
  await signInAsOwner(page, request)

  await page.getByRole('link', { name: 'Analytics' }).click()

  await expect(page).toHaveURL(/\/admin\/analytics(\?mode=daily&days=30)?$/)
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

test('the dashboard shows headline numbers, a chart and panels, and the range picker changes them', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    // the phone and web runs share the database: clear the rows an earlier run left
    await db`delete from plays where client_date = '2001-01-02'`
    const [owner] = await db`select id from "user" where email = 'owner@example.com'`
    // a play 20 days ago is in the 30 and 90 day ranges, not the 7 day one
    await db`
      insert into plays (user_id, mode, started_at, client_date, ip_country, device)
      values (${owner!.id}, 'practice', now() - interval '20 days', '2001-01-02', 'IS', 'tablet')`
    // and one 40 days ago, in the 30 day range before, so a change can be worked out
    await db`
      insert into plays (user_id, mode, started_at, client_date, ip_country, device)
      values (${owner!.id}, 'practice', now() - interval '40 days', '2001-01-02', 'IS', 'tablet')`
    await page.goto('/admin/analytics?days=7')
    const tablet = page.getByRole('region', { name: 'Devices' }).getByRole('listitem')
    await expect(tablet.filter({ hasText: 'Tablet' })).toHaveCount(0)

    await page.getByRole('link', { name: '30 days' }).click()
    await expect(page).toHaveURL(/days=30/)
    for (const name of ['Players', 'Plays', 'New players', 'Returning share', 'Plus starts']) {
      await expect(
        page.getByRole('term').filter({ hasText: new RegExp(`^${name}$`) }),
      ).toBeVisible()
    }
    await expect(
      page.getByText('players are in a round now').or(page.getByText('player is in a round now')),
    ).toBeVisible()
    await expect(page.getByTestId('day')).toHaveCount(30)
    await expect(tablet.filter({ hasText: 'Tablet' })).toHaveCount(1)
    await expect(
      page.getByRole('region', { name: 'Countries' }).getByText('🇮🇸 Iceland'),
    ).toBeVisible()
    await expect(page.getByTestId('bar').first()).toBeVisible()

    // each change is worded against the range before; the 40 day old play is in the range before
    for (const name of ['Players', 'Plays']) {
      await expect(
        page
          .getByRole('term')
          .filter({ hasText: new RegExp(`^${name}$`) })
          .locator('..'),
      ).toContainText(/[+-]?\d+% on the range before/)
    }
    // the chart's caption gives the day's players and plays
    await expect(page.getByRole('figure')).toContainText(/[\d,]+ players?, [\d,]+ plays?/)
    // the panels with nothing to count still draw; Kinds of play holds the practice play
    await expect(page.getByRole('region', { name: 'Challenges joined' })).toBeVisible()
    await expect(
      page.getByRole('region', { name: 'Kinds of play' }).getByRole('listitem').filter({
        hasText: 'Practice',
      }),
    ).toHaveCount(1)

    await page.getByRole('link', { name: '90 days' }).click()
    await expect(page.getByTestId('day')).toHaveCount(90)
    await page.screenshot({ path: test.info().outputPath('admin-dashboard.png'), fullPage: true })

    // a day picked far into the longer range must not break a shorter one
    await page.getByTestId('day').nth(60).hover()
    await page.getByRole('link', { name: '7 days' }).click()
    await expect(page.getByTestId('day')).toHaveCount(7)
    await expect(page.getByRole('figure')).toContainText(/[\d,]+ players?, [\d,]+ plays?/)
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  } finally {
    await db`delete from plays where client_date = '2001-01-02'`
    await db.end()
  }
})

test('a sign-up through a ?ref= link counts in the Promoters table', async ({
  page,
  request,
  browser,
}, testInfo) => {
  // the phone and web runs share the database: each has its own ref
  const ref = `e2e-${testInfo.project.name}-${Date.now().toString(36)}`.toLowerCase()
  const email = `${ref}@example.com`
  // a visitor of their own, in this project's viewport
  const visitor = await browser.newContext(testInfo.project.use)
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    const theirs = await visitor.newPage()
    await theirs.goto(`/?ref=${ref}`)
    // a later link does not replace the first
    await theirs.goto('/?ref=e2e-later')
    const asked = await theirs.request.post('/api/auth/sign-in/magic-link', {
      data: { email, callbackURL: '/' },
      headers: { origin: new URL(theirs.url()).origin },
    })
    expect(asked.ok()).toBe(true)
    const mail = await request.get(`/api/test/mail?to=${email}`)
    const { text } = (await mail.json()) as { text: string }
    await theirs.goto(text.match(/https?:\/\/\S+/)![0])

    await signInAsOwner(page, request)
    await page.goto('/admin/analytics?days=7')
    const rows = page.locator('section', { hasText: 'Promoters' }).getByRole('row')
    await expect(rows.filter({ hasText: ref }).getByRole('cell')).toHaveText(['1', '0'])
    await expect(rows.filter({ hasText: 'e2e-later' })).toHaveCount(0)
    await expect(rows.filter({ hasText: 'no ref' })).toHaveCount(1)
    await page.screenshot({
      path: `Logs/screens/${testInfo.project.name}-admin-promoters.png`,
      fullPage: true,
    })
  } finally {
    await visitor.close()
    await db`delete from "user" where email = ${email}`
    await db.end()
  }
})
