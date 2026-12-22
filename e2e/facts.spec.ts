import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { localDate } from '../src/features/play/local-date'
import { dropPin, lockButton } from './pin'

// four of today's five entries hold a fact (the first from Wikipedia); the fifth holds none
test("the result screen shows an entry's fact under its row, and nothing for an entry with none", async ({
  page,
}) => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  const [round] = await db<{ entry_ids: number[] }[]>`
    select entry_ids from rounds where date = ${localDate()}`
  const ids = round!.entry_ids
  try {
    await db`update entries set fact = null, fact_source = null where id = any(${ids})`
    await db`update entries set fact = 'Seeded fact ' || id || '.', fact_source = 'https://en.wikipedia.org/wiki/Example'
      where id = ${ids[0]!}`
    await db`update entries set fact = 'Seeded fact ' || id || '.' where id = any(${ids.slice(1, 4)})`

    await page.goto('/play')
    for (let i = 0; i < 5; i++) {
      await dropPin(page)
      await lockButton(page).click()
      await expect(page.getByTestId('status')).toBeVisible()
      await page.getByRole('button', { name: i === 4 ? 'See results' : 'Next' }).click()
    }

    const rows = page.getByRole('list', { name: 'Your answers' }).getByRole('listitem')
    await expect(rows).toHaveCount(5)
    await expect(page.getByTestId('fact')).toHaveCount(4)
    await expect(page.getByText('Did you know?')).toHaveCount(4)
    // each row holds its own entry's fact, and only the fetched one links to its source.
    // A seeded fact does not name its entry, so a row is found by its name alone.
    const named = await db<{ id: number; name: string }[]>`
      select id, name from entries where id = any(${ids})`
    const nameOf = (id: number) => named.find((n) => n.id === id)!.name
    // the whole name: "On" is also part of other names and places
    const rowOf = (id: number) => rows.filter({ has: page.getByText(nameOf(id), { exact: true }) })
    for (const id of ids.slice(0, 4)) {
      const row = rowOf(id)
      await expect(row).toHaveCount(1)
      await expect(row.getByTestId('fact')).toContainText(`Seeded fact ${id}.`)
    }
    const fetched = rowOf(ids[0]!)
    await expect(fetched.getByRole('link', { name: 'Wikipedia' })).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Wikipedia' })).toHaveCount(1)
    // the row of the entry with no fact has no fact in it
    await expect(rowOf(ids[4]!).getByTestId('fact')).toHaveCount(0)
  } finally {
    await db`update entries set fact = null, fact_source = null where id = any(${ids})`
    await db.end()
  }
})
