import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { dropPin, lockButton } from './pin'

test('a places round finishes, with no hint on the country card', async ({ page }) => {
  await page.goto('/places')
  const hint = page.getByRole('button', { name: 'Hint' })

  for (let i = 0; i < 5; i++) {
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText(`${i + 1}: playing`)
    // the round is a country, two regions, then two cities
    await expect(page.getByText(/^(Country|Region|City)$/)).toHaveText(
      ['Country', 'Region', 'Region', 'City', 'City'][i]!,
    )
    if (i === 0) await expect(hint).toHaveCount(0)
    else await expect(hint).toBeVisible()
    await dropPin(page)
    await lockButton(page).click()
    await expect(page.getByTestId('status')).toBeVisible()
    await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
  }

  await expect(page.getByTestId('results-title')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Your answers' }).getByRole('listitem')).toHaveCount(
    5,
  )
  const total = Number(
    (await page.getByTestId('results-total').innerText()).split('/')[0]!.replace(/,/g, ''),
  )

  // the server holds the total the browser reported, and the round
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    const rows = await db`
      select total, finished_at from plays where mode = 'places' order by id desc limit 1`
    expect(rows[0]!.total).toBe(total)
    expect(rows[0]!.finished_at).not.toBeNull()
  } finally {
    await db.end()
  }
})
