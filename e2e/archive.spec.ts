// The Archive (PRD §3.12): replaying a past round, and what an old one says.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { addDays } from '../src/core/dates'
import { dropPin, lockButton } from './pin'

// UTC, so the page's local date is the UTC date the rounds are made for
test.use({ timezoneId: 'UTC' })

const today = new Date().toISOString().slice(0, 10)
const recent = addDays(today, -3)
const old = addDays(today, -8)

const db = postgres(process.env.DATABASE_URL!, { max: 1 })
// the rounds this spec had to make: the smoke database may hold them already
let made: number[] = []

test.beforeAll(async () => {
  for (const [date, days] of [
    [recent, 3],
    [old, 8],
  ] as const) {
    await expect(async () => {
      const [now] = await db`select 1 from rounds where date = ${today}`
      expect(now).toBeDefined()
    }).toPass({ timeout: 15_000 })
    const added = await db`
      insert into rounds (date, number, entry_ids, source)
      select ${date}, number - ${days}, entry_ids, 'auto' from rounds where date = ${today}
      on conflict (date) do nothing
      returning id`
    made.push(...added.map((round) => round.id))
  }
})

test.afterAll(async () => {
  if (made.length) {
    await db`delete from plays where round_id in ${db(made)}`
    await db`delete from rounds where id in ${db(made)}`
  }
  made = []
  await db.end()
})

const numberOf = async (date: string) =>
  (await db`select number from rounds where date = ${date}`)[0]!.number as number

test('a guest replays a round from 3 days ago and the archive shows the score', async ({
  page,
}, testInfo) => {
  const number = await numberOf(recent)
  await page.goto('/archive')
  const row = page
    .getByRole('list', { name: 'Past rounds' })
    .getByRole('button', { name: new RegExp(`^Round ${number}\\b`) })
  await expect(row).toContainText('Play')
  await row.click()

  for (let i = 0; i < 5; i++) {
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText(`${i + 1}: playing`)
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }
  await expect(page.getByText(`#${number}`)).toBeVisible()
  const total = (await page.getByTestId('results-total').innerText()).split('/')[0]!.trim()

  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL(/\/archive$/)
  await expect(row).toContainText(total)
  await page.screenshot({ path: testInfo.outputPath('archive.png') })

  // played again, it starts from the first entry
  await row.click()
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('1: playing')
  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('Open it again from the Archive')
  await page.getByRole('dialog').getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page).toHaveURL(/\/archive$/)
})

test('a round from 8 days ago says it needs Plus, from the list and by its address', async ({
  page,
}) => {
  const number = await numberOf(old)
  await page.goto('/archive')
  const row = page
    .getByRole('list', { name: 'Past rounds' })
    .getByRole('button', { name: new RegExp(`^Round ${number}\\b`) })
  await expect(row).toContainText('Plus')
  await row.click()
  await expect(page.getByRole('status').getByText('Older rounds come with Plus.')).toBeVisible()
  await expect(page).toHaveURL(/\/archive$/)

  await page.goto(`/play?date=${old}`)
  await expect(page).toHaveURL(/\/archive$/)
  await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible()
})

// An address-bar value is anything: a date that is no date plays today's round
for (const bad of ['abc', '1900-02-29', '2026-13-45']) {
  test(`/play?date=${bad} plays today's round, not the error page`, async ({ page }) => {
    await page.goto(`/play?date=${bad}`)
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('1: playing')
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  })
}
