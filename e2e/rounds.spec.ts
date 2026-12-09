import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { signInAsOwner } from './sign-in-as-owner'

// UTC, so the page's local date is the round's UTC date
test.use({ timezoneId: 'UTC' })

const DAY = 24 * 60 * 60 * 1000
const dayAfterTomorrow = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10)
const name = `E2E Swap ${Date.now()}`

// the smoke database persists between runs: remove the entry, and the round the test made
test.afterEach(async ({ request }) => {
  await request.post('/api/test/clock', { data: { offsetMs: 0 } })
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    const [round] = await db`select id from rounds where date = ${dayAfterTomorrow}`
    if (round) {
      await db`delete from plays where round_id = ${round.id}`
      await db`delete from rounds where id = ${round.id}`
    }
    await db`delete from entries where name = ${name}`
  } finally {
    await db.end()
  }
})

test('an entry swapped into the day after tomorrow shows in that round when the clock reaches it', async ({
  page,
  request,
}) => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  let id: number
  try {
    ;[{ id }] = await db`
      insert into entries (name, initials, kind, label, category, tier, year, city, lat, lon, country, region)
      select ${name}, 'ES', 'brand', 'Dairy', slug, 1, 1990, 'Selfoss', 63.9, -21.0, 'Iceland', 'Southern'
      from categories order by id limit 1 returning id`
  } finally {
    await db.end()
  }

  await signInAsOwner(page, request)
  await page.goto('/admin/rounds')
  const row = page.locator(`[data-date="${dayAfterTomorrow}"]`)
  // today and tomorrow are read-only: no buttons
  const today = new Date().toISOString().slice(0, 10)
  await expect(page.locator(`[data-date="${today}"]`)).toContainText('Read-only')
  await expect(page.getByRole('button', { name: `Lock ${today}` })).toHaveCount(0)

  await row.getByRole('button', { name: `Regenerate ${dayAfterTomorrow}` }).click()
  await row.getByLabel(`Entry id for place 1 of ${dayAfterTomorrow}`).fill(String(id))
  await row.getByRole('button', { name: `Swap place 1 of ${dayAfterTomorrow}` }).click()
  await expect(row).toContainText(`#${id} ${name}`)

  // the server's clock and the page's both reach noon UTC on that day
  const noon = new Date(`${dayAfterTomorrow}T12:00:00Z`).getTime()
  await request.post('/api/test/clock', { data: { offsetMs: noon - Date.now() } })
  await page.clock.install({ time: noon })
  await page.goto('/play')
  await expect(page.getByTestId('entry-name')).toHaveText(name)
})
