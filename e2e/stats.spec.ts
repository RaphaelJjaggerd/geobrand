// Stats (PRD §3.12): the four numbers and the last rounds as bars.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { localDate } from '../src/features/play/local-date'
import { open, sheet, signInByLink } from './sign-in-by-link'

test('Stats shows an account its streak, numbers and last rounds', async ({
  page,
  request,
}, testInfo) => {
  const email = `counter-${testInfo.project.name}-${Date.now()}@example.com`
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await open(page)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await signInByLink(page, request, email)
    const [account] = await db`select id from "user" where email = ${email}`

    // two finished rounds, yesterday and today, with one guess of two in the right region
    const [first, second] = await db`select id, number, entry_ids from rounds order by date limit 2`
    const yesterday = new Date(Date.now() - 86_400_000)
    for (const [round, day, total] of [
      [first!, yesterday, 4620],
      [second!, new Date(), 3100],
    ] as const) {
      const [play] = await db`
        insert into plays (user_id, round_id, mode, started_at, finished_at, total, client_date)
        values (${account!.id}, ${round.id}, 'daily', ${day}, ${day}, ${total}, ${localDate(day)})
        returning id`
      await db`
        insert into guesses
          (play_id, user_id, entry_id, idx, shown_at, guessed_at, matched_answer, km_off, points)
        values (${play!.id}, ${account!.id}, ${round.entry_ids[0]}, 0, ${day}, ${day},
          ${total > 4000 ? 'base' : null}, ${total > 4000 ? 0 : null}, 0)`
    }

    await page.getByRole('link', { name: 'Stats' }).click()

    const tile = (label: string) =>
      page.getByTestId('tiles').locator('div', { hasText: label }).last()
    await expect(tile('Day streak').locator('b')).toHaveText('2')
    await expect(tile('Best score').locator('b')).toHaveText('4,620')
    await expect(tile('Rounds played').locator('b')).toHaveText('2')
    await expect(tile('Right region').locator('b')).toHaveText('50%')
    const bars = page.getByRole('list', { name: 'Your last rounds' }).getByRole('listitem')
    await expect(bars).toHaveText([
      `Round ${first!.number}: 4,620`,
      `Round ${second!.number}: 3,100`,
    ])
    // the higher score stands taller
    const height = async (n: number) => (await bars.nth(n).getByTestId('bar').boundingBox())!.height
    expect(await height(0)).toBeGreaterThan((await height(1)) + 10)
    await page.screenshot({ path: testInfo.outputPath('stats.png') })
  } finally {
    await db.end()
  }
})

test("Stats shows an account on today's leaderboard", async ({ page, request }, testInfo) => {
  const email = `ranked-${testInfo.project.name}-${Date.now()}@example.com`
  // as long as a nickname may be, to see that the row holds it
  const nickname = 'Wilhelmina Achterberg-Mwangi J'
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await open(page)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await signInByLink(page, request, email)
    const [account] = await db`
      update "user" set nickname = ${nickname} where email = ${email} returning id`

    await page.getByRole('link', { name: 'Stats' }).click()
    await expect(page.getByText("Play today's round to get on the board.")).toBeVisible()

    const today = localDate()
    await db`
      insert into plays (user_id, round_id, mode, started_at, finished_at, total, client_date)
      select ${account!.id}, id, 'daily', now(), now(), 4999, ${today}
      from rounds where date = ${today}`
    await page.reload()

    const own = page
      .getByRole('list', { name: "Today's leaderboard" })
      .getByRole('listitem')
      .filter({ hasText: nickname })
    await expect(own).toContainText('4,999')
    // "(you)" stands apart from the name, so a long name cannot cut it off
    await expect(own.getByText('(you)', { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByText("Play today's round to get on the board.")).toBeHidden()
    // the score is not pushed off the side by the long name
    const box = (await own.getByText('4,999').boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    await own.scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('leaderboard.png') })
  } finally {
    // off the board again, so later runs start without it
    await db`delete from "user" where email = ${email}`
    await db.end()
  }
})

test('Stats gives a guest no streak and offers to sign in', async ({ page }, testInfo) => {
  await open(page)
  await page.getByRole('link', { name: 'Stats' }).click()

  await expect(page.getByText('Finish a round and its score shows here.')).toBeVisible()
  await expect(page.getByTestId('tiles')).not.toContainText('Day streak')
  await expect(page.getByText('Sign in to appear on the leaderboard.')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('stats-guest.png'), fullPage: true })
  await page.getByRole('button', { name: 'Sign in to keep a streak' }).click()
  await expect(sheet(page).getByTestId('sign-in-reason')).toContainText('keeps your streak')
})
