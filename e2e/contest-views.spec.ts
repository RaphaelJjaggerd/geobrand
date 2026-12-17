// The player's views of contests (PRD §3.15), end to end, as a member in Kenya: the warning before
// a hint that counts 0, the place on the daily result, and the Contests page.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { kenyaURL } from '../playwright.config'
import { dropPin, lockButton } from './pin'
import { sheet } from './sign-in-by-link'

// the browser's day is the contest country's day, so the round played is the one the board reads
test.use({ baseURL: kenyaURL, timezoneId: 'Africa/Nairobi' })

const email = 'contest-views@example.com'

test.beforeEach(async () => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from contests where code in ('E2EVIEW', 'E2EOPEN')`
    await db`delete from "user" where email = ${email}`
    for (const [code, name] of [
      ['E2EVIEW', 'E2E View'],
      ['E2EOPEN', 'E2E Open'],
    ] as const) {
      await db`insert into contests (code, partner_name, prize, country, city, first_day, last_day,
        winners_per_day, claim_days, terms)
        values (${code}, ${name}, 'A voucher', 'KE', 'Nairobi',
        (now() at time zone 'Africa/Nairobi')::date - 1,
        (now() at time zone 'Africa/Nairobi')::date + 30, 1, 14, 'Entry is free.')`
    }
  } finally {
    await db.end()
  }
})

test('a member is warned before a hint that counts 0, sees their place, and finds it on the Contests page', async ({
  page,
  request,
}) => {
  await page.goto('/stats')
  await page.getByRole('button', { name: 'Sign in to keep a streak' }).click()
  await sheet(page).getByLabel('Email').fill(email)
  await sheet(page).getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Check your email for the link.')
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  await page.goto(text.match(/https?:\/\/\S+/)![0])
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`insert into contest_members (contest_id, user_id, created_at)
      select c.id, u.id, now() - interval '2 days' from contests c, "user" u
      where c.code = 'E2EVIEW' and u.email = ${email}`
  } finally {
    await db.end()
  }

  const hint = page.getByRole('button', { name: 'Hint', exact: true })
  await page.goto('/play')
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  // the free hint counts, so there is nothing to warn about
  await hint.click()
  await expect(page.getByTestId('hint')).toBeVisible()
  await dropPin(page)
  await lockButton(page).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')

  // the second hint would count 0 in the contest: told first, and Not now takes no hint
  await hint.click()
  const warning = page.getByRole('dialog', { name: 'This hint counts 0' })
  await expect(warning.getByTestId('hint-warning')).toHaveText(
    "This entry won't count in E2E View.",
  )
  await warning.getByRole('button', { name: 'Not now' }).click()
  await expect(warning).toBeHidden()
  await expect(page.getByRole('dialog', { name: 'Out of free hints' })).toBeHidden()
  // Take the hint goes on to the hint itself, which a free player has spent
  await hint.click()
  await warning.getByRole('button', { name: 'Take the hint' }).click()
  await expect(page.getByRole('dialog', { name: 'Out of free hints' })).toBeVisible()
  await page
    .getByRole('dialog', { name: 'Out of free hints' })
    .getByRole('button', { name: 'Not now' })
    .click()

  for (let i = 1; i < 5; i++) {
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  await expect(page.getByTestId('results-contest')).toHaveText('E2E View contest: place 1')

  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Contests' }).click()
  await expect(page.getByRole('heading', { name: 'Contests', exact: true })).toBeVisible()
  const mine = page.getByRole('heading', { name: 'E2E View' })
  await expect(mine).toBeVisible()
  await expect(page.getByText(/your place: 1/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'E2E Open' })).toBeVisible()
  await expect(sheet(page)).toBeHidden()
})
