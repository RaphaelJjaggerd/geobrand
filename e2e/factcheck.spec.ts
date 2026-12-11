import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { signInAsOwner } from './sign-in-as-owner'

// the smoke servers run no factcheck worker (playwright.config.ts), so a queued job stays
const db = postgres(process.env.DATABASE_URL!, { max: 1 })
const clearJobs = () => db`delete from pgboss.job where name = 'factcheck'`

test.afterEach(async () => {
  await clearJobs()
})
test.afterAll(async () => {
  await db.end()
})

test('the editor queues a factcheck of that entry only', async ({ page, request }) => {
  const [entry] = await db`select id from entries where name = 'Eliud Kipchoge'`
  await signInAsOwner(page, request)
  await page.goto(`/admin/entry/${entry!.id}`)
  await clearJobs()

  // a click before the page has hydrated does nothing, so click until it answers
  await expect(async () => {
    await page.getByRole('button', { name: 'Run factcheck on this entry' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Queued:' })).toBeVisible({
      timeout: 2000,
    })
  }).toPass({ timeout: 15_000 })

  const jobs = await db`select data from pgboss.job where name = 'factcheck'`
  expect(jobs.length).toBeGreaterThan(0)
  for (const job of jobs) expect(job.data).toEqual({ ids: [entry!.id] })
})
