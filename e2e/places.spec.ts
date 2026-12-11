import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { makePlus } from './make-plus'
import { dropPin, lockButton } from './pin'
import { open } from './sign-in-by-link'

test('the hint does not restart the card timer, and the second hint opens the Plus sheet', async ({
  page,
}) => {
  await page.goto('/places')
  const timer = page.getByRole('timer')
  const left = async () => Number((await timer.innerText()).trim())
  const hint = page.getByRole('button', { name: 'Hint', exact: true })

  // the country card has no hint
  await expect(page.getByText(/^(Country|Region|City)$/)).toHaveText('Country')
  await dropPin(page)
  await lockButton(page).click()
  await page.getByRole('button', { name: 'Next' }).click()

  await expect(page.getByText(/^(Country|Region|City)$/)).toHaveText('Region')
  await page.waitForTimeout(3000)
  const before = await left()
  expect(before).toBeLessThan(28)
  await hint.click()
  await expect(page.getByTestId('hint')).toBeVisible()
  await page.waitForTimeout(700)
  expect(await left()).toBeLessThanOrEqual(before)

  await dropPin(page)
  await lockButton(page).click()
  await page.getByRole('button', { name: 'Next' }).click()

  // one free hint a round: the next card's hint asks for Plus
  await expect(page.getByText(/^(Country|Region|City)$/)).toHaveText('Region')
  await hint.click()
  const sheet = page.getByRole('dialog', { name: 'Out of free hints' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Go Plus' })).toBeVisible()
  await expect(page.getByTestId('hint')).toHaveCount(0)
})

test('a Plus player takes a second hint on the places screen with no sheet', async ({ page }) => {
  await open(page)
  await makePlus(page)
  await page.goto('/places')
  const hint = page.getByRole('button', { name: 'Hint', exact: true })

  await expect(page.getByText(/^(Country|Region|City)$/)).toHaveText('Country')
  await dropPin(page)
  await lockButton(page).click()
  await page.getByRole('button', { name: 'Next' }).click()

  await expect(page.getByText(/^(Country|Region|City)$/)).toHaveText('Region')
  await hint.click()
  await expect(page.getByTestId('hint')).toBeVisible()
  await dropPin(page)
  await lockButton(page).click()
  await page.getByRole('button', { name: 'Next' }).click()

  // the second hint of the round: the free one is spent, and Plus needs no sheet
  await expect(page.getByText(/^(Country|Region|City)$/)).toHaveText('Region')
  await hint.click()
  await expect(page.getByTestId('hint')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Out of free hints' })).toHaveCount(0)
})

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
