import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { fillEntry, iceland, tapPlace } from './entry-form'
import { signInAsOwner } from './sign-in-as-owner'

// UTC, so the page's local date is the round's UTC date
test.use({ timezoneId: 'UTC' })

const DAY = 24 * 60 * 60 * 1000
const dayAfterTomorrow = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10)
const name = `E2E Swap ${Date.now()}`

type Round = {
  id: number
  entry_ids: number[]
  source: string
  locked: boolean
  flagged: boolean
}
let before: Round | undefined

// the server fills this round at start; other specs need it, so it is put back, not deleted
test.beforeEach(async () => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await expect(async () => {
      ;[before] = await db<Round[]>`
        select id, entry_ids, source, locked, flagged from rounds where date = ${dayAfterTomorrow}`
      expect(before).toBeDefined()
    }).toPass({ timeout: 15_000 })
  } finally {
    await db.end()
  }
})

// the smoke database persists between runs: restore the round, remove the play and the entry
test.afterEach(async ({ request }) => {
  await request.post('/api/test/clock', { data: { offsetMs: 0 } })
  if (!before) return
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from plays where round_id = ${before.id}`
    await db`
      update rounds set entry_ids = ${before.entry_ids}, source = ${before.source},
        locked = ${before.locked}, flagged = ${before.flagged}
      where id = ${before.id}`
    await db`delete from entries where name = ${name}`
  } finally {
    await db.end()
  }
})

test('a refused swap says why next to the place it was for', async ({ page, request }) => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  const [second] = await db`select name from entries where id = ${before!.entry_ids[1]!}`
  await db.end()
  await signInAsOwner(page, request)
  await page.goto('/admin/rounds')
  const label = `Swap place 1 of ${dayAfterTomorrow}`
  const place = page
    .locator(`[data-date="${dayAfterTomorrow}"]`)
    .getByRole('listitem')
    .filter({ has: page.getByLabel(label) })
  const found = place.getByRole('button').filter({ hasText: second!.name })
  // typing before the page has hydrated finds nothing: type again until it does
  await expect(async () => {
    await place.getByLabel(label).fill('')
    await place.getByLabel(label).fill(second!.name)
    await expect(found.first()).toBeVisible({ timeout: 2000 })
  }).toPass()

  // the entry in place 2 cannot also take place 1
  await found.first().click()

  await expect(place.getByRole('alert')).toHaveText('That entry is already in the round')
})

test('an entry swapped into the day after tomorrow shows in that round when the clock reaches it', async ({
  page,
  request,
}) => {
  await signInAsOwner(page, request)

  // the entry is made in the editor (3.3), with a map point
  await page.goto('/admin/entry/new')
  await fillEntry(page, name)
  await page.getByLabel('Country', { exact: true }).fill('Iceland')
  await tapPlace(page, iceland)
  await page.getByRole('button', { name: 'Save entry' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/entry\/\d+/)
  const id = Number(/\/admin\/entry\/(\d+)/.exec(page.url())![1])

  await page.goto('/admin/rounds')
  const row = page.locator(`[data-date="${dayAfterTomorrow}"]`)
  // today and tomorrow are read-only: no buttons
  const today = new Date().toISOString().slice(0, 10)
  await expect(page.locator(`[data-date="${today}"]`)).toContainText('Read-only')
  await expect(page.getByRole('button', { name: `Lock ${today}` })).toHaveCount(0)

  // part of the name, in the wrong case, finds it; picking it swaps it in
  const search = row.getByLabel(`Swap place 1 of ${dayAfterTomorrow}`)
  const found = row.getByRole('button', { name: new RegExp(`^${name} `) })
  // typing before the page has hydrated finds nothing: type again until it does
  await expect(async () => {
    await search.fill('')
    await search.fill(name.slice('E2E '.length).toLowerCase())
    await expect(found).toBeVisible({ timeout: 2000 })
  }).toPass()
  await found.click()
  await expect(row.getByRole('listitem').first()).toContainText(`#${id} ${name}`)
  await expect(search).toHaveValue('')

  // the server's clock and the page's both reach noon UTC on that day
  const noon = new Date(`${dayAfterTomorrow}T12:00:00Z`).getTime()
  await request.post('/api/test/clock', { data: { offsetMs: noon - Date.now() } })
  await page.clock.install({ time: noon })
  await page.goto('/play')
  await expect(page.getByTestId('entry-name')).toHaveText(name)
})
