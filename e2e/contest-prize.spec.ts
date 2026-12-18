// A winner's prize (PRD §3.15), end to end: the winner reads the voucher and the claim window on
// the contest page, and a member who did not win does not.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { kenyaURL } from '../playwright.config'
import { sheet } from './sign-in-by-link'

test.use({ baseURL: kenyaURL, timezoneId: 'Africa/Nairobi' })

const winner = 'contest-prize-win@example.com'
const other = 'contest-prize-other@example.com'

async function seed(winnerEmail: string) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from contests where code = 'E2EPRIZE'`
    await db`insert into contests (code, partner_name, prize, country, city, first_day, last_day,
      winners_per_day, claim_days, terms)
      values ('E2EPRIZE', 'E2E Prize', 'A voucher', 'KE', 'Nairobi',
      (now() at time zone 'Africa/Nairobi')::date - 3,
      (now() at time zone 'Africa/Nairobi')::date + 30, 1, 21, 'Entry is free.')`
    await db`insert into contest_members (contest_id, user_id, created_at)
      select c.id, u.id, now() - interval '4 days' from contests c, "user" u
      where c.code = 'E2EPRIZE' and u.email in (${winner}, ${other})`
    await db`insert into contest_days (contest_id, day)
      select c.id, (now() at time zone 'Africa/Nairobi')::date - 1 from contests c where c.code = 'E2EPRIZE'`
    await db`insert into contest_winners (contest_id, day, place, user_id, total, prize)
      select c.id, (now() at time zone 'Africa/Nairobi')::date - 1, 1, u.id, 1200, 'Voucher PRIZE-4471'
      from contests c, "user" u where c.code = 'E2EPRIZE' and u.email = ${winnerEmail}`
  } finally {
    await db.end()
  }
}

async function signIn(
  page: import('@playwright/test').Page,
  request: import('@playwright/test').APIRequestContext,
  email: string,
) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from "user" where email = ${email}`
  } finally {
    await db.end()
  }
  await page.goto('/stats')
  await page.getByRole('button', { name: 'Sign in to keep a streak' }).click()
  await sheet(page).getByLabel('Email').fill(email)
  await sheet(page).getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Check your email for the link.')
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  await page.goto(text.match(/https?:\/\/\S+/)![0])
}

test('the winner sees the voucher and the claim window; another member does not', async ({
  page,
  request,
}, testInfo) => {
  await signIn(page, request, winner)
  await seed(winner)
  await page.goto('/contest/E2EPRIZE')
  await expect(page.getByText('Your prize: Voucher PRIZE-4471')).toBeVisible()
  await expect(page.getByText('Collect it within 21 days.')).toBeVisible()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `Logs/screens/${testInfo.project.name}-contest-prize.png` })

  await page.context().clearCookies()
  await signIn(page, request, other)
  await seed(winner)
  await page.goto('/contest/E2EPRIZE')
  await expect(page.getByText('You are in this contest')).toBeVisible()
  await expect(page.getByText('PRIZE-4471')).toHaveCount(0)
})
