// The contest page and joining (PRD §3.15), end to end, as a player in Kenya: open the link,
// sign in, join, and the page shows them as a member. The QR code encodes the page's URL.
import { expect, test } from '@playwright/test'
import qrcode from 'qrcode-generator'
import postgres from 'postgres'

import { kenyaURL } from '../playwright.config'
import { longAddressGoesToList } from './long-address'
import { sheet } from './sign-in-by-link'

test.use({ baseURL: kenyaURL })

const code = 'E2EJOIN'

test.beforeEach(async () => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from contests where code = ${code}`
    await db`insert into contests (code, partner_name, prize, country, city, first_day, last_day,
      winners_per_day, claim_days, terms)
      values (${code}, 'Java House', 'A coffee voucher', 'KE', 'Nairobi', current_date - 1,
      current_date + 30, 2, 14, 'Entry is free. Skill decides.')`
  } finally {
    await db.end()
  }
})

test('a player opens the link, signs in, joins, and is shown as a member; the QR code is the page URL', async ({
  page,
  request,
}) => {
  await page.goto(`/contest/${code.toLowerCase()}`)
  await expect(page.getByRole('heading', { name: 'Java House' })).toBeVisible()
  await expect(page.getByText('Prize: A coffee voucher')).toBeVisible()
  await expect(page.getByText('Entry is free. Skill decides.')).toBeVisible()

  // the QR code's squares are those of a code made for this page's address
  const url = page.url()
  const expected = qrcode(0, 'M')
  expected.addData(url)
  expected.make()
  const drawn = await page
    .getByRole('img', { name: /QR code/ })
    .locator('rect')
    .evaluateAll((rects) => rects.map((r) => `${r.getAttribute('x')},${r.getAttribute('y')}`))
  const want: string[] = []
  for (let y = 0; y < expected.getModuleCount(); y++)
    for (let x = 0; x < expected.getModuleCount(); x++)
      if (expected.isDark(y, x)) want.push(`${x + 4},${y + 4}`)
  expect(drawn).toEqual(want)

  // a guest who taps Join is asked to sign in
  await page.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(sheet(page)).toBeVisible()
  // the sheet's link comes back to the contest page, not the home page
  const email = 'contest-player@example.com'
  await sheet(page).getByLabel('Email').fill(email)
  await sheet(page).getByRole('button', { name: 'Send me a sign-in link' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Check your email for the link.')
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  await page.goto(text.match(/https?:\/\/\S+/)![0])
  await page.goto(`/contest/${code}`)
  await page.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(page.getByText('You are in this contest')).toBeVisible()
  await page.reload()
  await expect(page.getByText('You are in this contest')).toBeVisible()
})

// there is no contests list yet (9.6), so an over-long code goes home
longAddressGoesToList('/contest/$code', {
  url: /\/$/,
  shows: (page) => page.locator('.globe canvas'),
})
