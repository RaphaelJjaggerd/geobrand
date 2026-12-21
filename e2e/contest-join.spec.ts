// The contest page and joining (PRD §3.15), end to end, as a player in Kenya: open the link,
// sign in, join, and the page shows them as a member. The QR code encodes the page's URL.
import { expect, test } from '@playwright/test'
import qrcode from 'qrcode-generator'

import { kenyaURL } from '../playwright.config'
import { longAddressGoesToList } from './long-address'
import { contestFixture, nairobiDay } from '../tests/setup/contest-fixture'
import { sheet, signInByLink } from './sign-in-by-link'

test.use({ baseURL: kenyaURL })

const code = 'E2EJOIN'

const fx = contestFixture(process.env.DATABASE_URL!)
const email = 'contest-player@example.com'

test.beforeEach(async () => {
  await fx.signUpEmail(email)
  await fx.contest({
    code,
    prize: 'A coffee voucher',
    firstDay: nairobiDay(-1),
    lastDay: nairobiDay(30),
    terms: 'Entry is free. Skill decides.',
  })
})

test.afterEach(() => fx.remove())
test.afterAll(() => fx.end())

test('a player opens the link, signs in, joins, and is shown as a member; the QR code is the page URL', async ({
  page,
  request,
}) => {
  await page.goto(`/challenge/${code.toLowerCase()}`)
  await expect(page.getByRole('heading', { name: 'Java House' })).toBeVisible()
  await expect(page.getByText('Prize: A coffee voucher')).toBeVisible()
  await expect(page.getByText('Entry is free. Skill decides.')).toBeVisible()

  // the QR code's squares are those of a code made for this page's address
  const url = new URL(page.url()).origin + `/challenge/${code}`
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
  await signInByLink(page, request, email, { globe: false })
  await page.goto(`/challenge/${code}`)
  await page.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(page.getByText('You are in this challenge')).toBeVisible()
  await page.reload()
  await expect(page.getByText('You are in this challenge')).toBeVisible()
})

// an over-long code goes home
longAddressGoesToList('/challenge/$code', {
  url: /\/$/,
  shows: (page) => page.locator('.globe canvas'),
})
