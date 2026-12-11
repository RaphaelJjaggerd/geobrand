import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { signInAsOwner } from './sign-in-as-owner'

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

test('the owner reads the 30 day charts on the Overview', async ({ page, request }, testInfo) => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    // the phone and web runs share the database, so both write the same rows
    for (const [ago, players, plays, finished] of [
      [1, 40, 60, 45],
      [2, 25, 30, 12],
      [5, 10, 12, 12],
    ] as const) {
      await db`
        insert into daily_stats (date, players, new_players, plays, finished, avg_score, signups)
        values (${daysAgo(ago)}, ${players}, 0, ${plays}, ${finished}, 3100, 3)
        on conflict (date) do update set players = excluded.players, new_players = 0,
          plays = excluded.plays, finished = excluded.finished, avg_score = 3100,
          signups = 3, plus_buys = 0, revenue = 0`
    }
    await db`delete from daily_stats where date = ${daysAgo(3)}`
  } finally {
    await db.end()
  }

  await signInAsOwner(page, request)

  await expect(page.getByRole('heading', { name: 'Last 30 days' })).toBeVisible()
  const players = page.getByRole('slider', { name: 'Players' })
  const finishRate = page.getByRole('slider', { name: 'Finish rate' })
  await expect(players).toHaveAttribute('aria-valuetext', `${daysAgo(1)}: 40`)
  await expect(finishRate).toHaveAttribute('aria-valuetext', `${daysAgo(1)}: 75%`)

  // the arrow keys move every chart to the same day
  await players.press('ArrowLeft')
  await expect(players).toHaveAttribute('aria-valuetext', `${daysAgo(2)}: 25`)
  await expect(finishRate).toHaveAttribute('aria-valuetext', `${daysAgo(2)}: 40%`)
  await players.press('ArrowLeft')
  await expect(players).toHaveAttribute('aria-valuetext', `${daysAgo(3)}: No data`)

  // and so does pointing at a column: the fifth from the right is 5 days ago
  await players.getByTestId('day').nth(25).hover()
  await expect(finishRate).toHaveAttribute('aria-valuetext', `${daysAgo(5)}: 100%`)

  await page.getByText('Show as a table').click()
  await expect(
    page.getByRole('row', { name: new RegExp(`^${daysAgo(1)} 40 60 75%`) }),
  ).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('admin-overview.png'), fullPage: true })
})
