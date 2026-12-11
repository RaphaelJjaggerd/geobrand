import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'

import { localDate } from '../src/features/play/local-date'
import { dropPin, lockButton } from './pin'

// plays one entry and returns the points it scored
async function playEntry(page: Page, last: boolean) {
  await dropPin(page)
  await lockButton(page).click()
  await expect(page.getByTestId('status')).toBeVisible()
  const points = Number((await page.getByTestId('points').innerText()).replace(/[+,]/g, ''))
  await page.getByRole('button', { name: last ? 'See results' : 'Next' }).click()
  return points
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test('a guest plays five entries, sees the results and copies the share text', async ({
  page,
}, testInfo) => {
  // somebody else who finished today's round with nothing, so there is a player to compare with
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  const today = localDate()
  const [rival] = await db`
    insert into plays (round_id, mode, started_at, finished_at, total, client_date)
    select id, 'daily', now(), now(), 0, ${today} from rounds where date = ${today}
    returning id`
  let total: string
  try {
    await page.goto('/play')
    for (let i = 0; i < 5; i++) {
      await expect(page.getByRole('list', { name: 'Progress' })).toContainText(`${i + 1}: playing`)
      await playEntry(page, i === 4)
    }

    await expect(page.getByTestId('results-title')).toHaveText(
      /Brand master!|Sharp eye!|Getting there|Tough round/,
    )
    await expect(
      page.getByRole('list', { name: 'Your answers' }).getByRole('listitem'),
    ).toHaveCount(5)
    // a grade is said in words, with a legend
    await expect(page.getByText('RegionCountryMissed', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'Your answers' }).getByText(/^(Region|Country|Missed)$/),
    ).toHaveCount(5)
    total = (await page.getByTestId('results-total').innerText()).split('/')[0]!.trim()
    await expect(page.getByTestId('results-better')).toHaveText(/^Better than \d+% of players\.$/)
    await page.screenshot({ path: testInfo.outputPath('results.png') })
  } finally {
    await db`delete from plays where id = ${rival!.id}`
    await db.end()
  }

  await page.getByRole('button', { name: 'Share result' }).click()
  await expect(page.getByRole('button', { name: 'Copied!' })).toBeVisible()
  // the clipboard may turn line ends into CRLF
  const text = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', '')
  const share = new RegExp(String.raw`^.+ #\d+ {2}${total}/5,000` + '\\n[🟩🟨🟥]{5}$', 'u')
  expect(text).toMatch(share)

  // reloading the page shows the same results, and Today offers them
  await page.goto('/play')
  await expect(page.getByTestId('results-total')).toContainText(total)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: "See today's result" })).toBeVisible()
})

test('leaving and returning resumes at the next entry', async ({ page }) => {
  await page.goto('/play')
  const firstPoints = await playEntry(page, false)
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
  const second = await page.getByTestId('entry-name').innerText()

  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Leave this round?' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play today' })).toBeVisible()

  await page.getByRole('button', { name: 'Play today' }).click()
  await expect(page.getByTestId('entry-name')).toHaveText(second)
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
  // the chip carries the first entry's points over
  const first = Number((await page.getByTestId('score-chip').innerText()).replaceAll(',', ''))
  expect(first).toBe(firstPoints)
})

test.describe('coming back after the open entry timed out', () => {
  test.afterEach(async ({ request }) => {
    await request.post('/api/test/clock', { data: { offsetMs: 0 } })
  })

  test('on the first entry it counts as missed and the second one is shown', async ({
    page,
    request,
  }) => {
    await page.goto('/play')
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('1: playing')

    await request.post('/api/test/clock', { data: { offsetMs: 34_000 } })
    await page.goto('/play')

    const progress = page.getByRole('list', { name: 'Progress' })
    await expect(progress).toContainText('1: missed')
    await expect(progress).toContainText('2: playing')
    await expect(page.getByTestId('score-chip')).toHaveText('0')
  })

  test('in the middle of the round the entry counts as missed and the next one is shown', async ({
    page,
    request,
  }) => {
    await page.goto('/play')
    await playEntry(page, false)
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')

    await request.post('/api/test/clock', { data: { offsetMs: 34_000 } })
    await page.goto('/play')

    const progress = page.getByRole('list', { name: 'Progress' })
    await expect(progress).toContainText('2: missed')
    await expect(progress).toContainText('3: playing')
    await expect(progress).not.toContainText('1: to play')
  })

  test('on the fifth entry the round ends with five rows and the last one missed', async ({
    page,
    request,
  }) => {
    await page.goto('/play')
    for (let i = 0; i < 4; i++) await playEntry(page, false)
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('5: playing')

    await request.post('/api/test/clock', { data: { offsetMs: 34_000 } })
    await page.goto('/play')

    const rows = page.getByRole('list', { name: 'Your answers' }).getByRole('listitem')
    await expect(rows).toHaveCount(5)
    await expect(rows.last()).toContainText('Out of time')
    await expect(rows.last()).toContainText('Missed')
  })
})

test('when the page has no clipboard, the share text is left to copy by hand', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await page.goto('/play')
  for (let i = 0; i < 5; i++) await playEntry(page, i === 4)

  await page.getByRole('button', { name: 'Share result' }).click()
  const shape = String.raw`#\d+ {2}[\d,]+/5,000` + '\\n[🟩🟨🟥]{5}$'
  await expect(page.getByLabel('Share text')).toHaveValue(new RegExp(shape, 'u'))
})

test.describe('the free hint', () => {
  test('shows the country, caps the entry at 500, and the second hint opens the Plus sheet', async ({
    page,
  }) => {
    await page.goto('/play')
    await expect(page.getByTestId('entry-name')).not.toBeEmpty()

    await page.getByRole('button', { name: 'Hint', exact: true }).click()
    await expect(page.getByTestId('hint')).toContainText(/^Hint: .+ This entry scores at most 500/)
    const hint = await page.getByTestId('hint').innerText()

    // the reveal names the country of the answer it scored against; the hint named it first
    await dropPin(page)
    await lockButton(page).click()
    const region = await page.getByTestId('region').innerText()
    const country = region.split(', ').at(-1)!
    const named = hint
      .replace(/^Hint: /, '')
      .split('. This entry')[0]!
      .split(' or ')
    expect(named).toContain(country)
    await page.getByRole('button', { name: 'Next' }).click()

    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
    await page.getByRole('button', { name: 'Hint', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Out of free hints' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Go Plus' })).toBeVisible()
    await expect(page.getByTestId('hint')).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Not now' }).click()
    await expect(sheet).toBeHidden()
  })
})

test.describe('reporting an answer', () => {
  test('the report button is used up after sending, and the sheet sends the reason', async ({
    page,
  }) => {
    await page.goto('/play')
    await dropPin(page)
    await lockButton(page).click()
    await expect(page.getByTestId('status')).toBeVisible()

    await page.getByRole('button', { name: 'Report this answer' }).click()
    const sheet = page.getByRole('dialog', { name: 'Report this answer' })
    // the sheet names the answer as the reveal shows it: "Name: Place, Region"
    const place = (await page
      .getByTestId('region')
      .locator('xpath=preceding-sibling::b')
      .textContent())!
    const region = (await page.getByTestId('region').textContent())!
    await expect(sheet.getByText(new RegExp(`: ${place}, ${region}$`))).toBeVisible()
    await sheet.getByRole('button', { name: 'Founded elsewhere' }).click()
    await sheet.getByLabel('Anything to add?').fill('Founded in Genoa')
    const sent = page.waitForRequest(
      (request) => request.method() === 'POST' && (request.postData() ?? '').includes('Genoa'),
    )
    await sheet.getByRole('button', { name: 'Send report' }).click()
    expect((await sent).postData()).toContain('founded')

    await expect(sheet).toBeHidden()
    await expect(page.getByText('Thanks. We will check this answer.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Report sent' })).toBeDisabled()

    // the next entry has its own button
    await page.getByRole('button', { name: 'Next' }).click()
    await dropPin(page)
    await lockButton(page).click()
    await expect(page.getByRole('button', { name: 'Report this answer' })).toBeEnabled()
  })
})

test('the reveal says how other players did, once an entry has stats', async ({
  page,
}, testInfo) => {
  // the nightly job's rows, for whichever entry comes up
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    // the smoke database may have rows already, from a job that ran on it
    await db`delete from entry_stats`
    await db`
      insert into entry_stats (entry_id, plays, country_pct, region_pct, updated_at)
      select id, 8, 62, 31, now() from entries`
    await page.goto('/play')
    await dropPin(page)
    await expect(page.getByTestId('crowd')).toBeHidden()
    await lockButton(page).click()

    await expect(page.getByTestId('crowd')).toHaveText(
      '62% of players found the country, 31% the region.',
    )
    await page.screenshot({ path: testInfo.outputPath('crowd.png') })
  } finally {
    await db`delete from entry_stats`
    await db.end()
  }
})
