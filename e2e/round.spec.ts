import { expect, test, type Page } from '@playwright/test'

const lockButton = (page: Page) => page.getByRole('button', { name: 'Lock it in' })

// the map arrives after the page; tap until the pin is down
async function dropPin(page: Page) {
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  await expect(async () => {
    await page.locator('.globe').click()
    await expect(lockButton(page)).toBeEnabled({ timeout: 500 })
  }).toPass()
}

async function playEntry(page: Page, last: boolean) {
  await dropPin(page)
  await lockButton(page).click()
  await expect(page.getByTestId('status')).toBeVisible()
  await page.getByRole('button', { name: last ? 'See results' : 'Next' }).click()
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test('a guest plays five entries, sees the results and copies the share text', async ({ page }) => {
  await page.goto('/play')
  for (let i = 0; i < 5; i++) {
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText(`${i + 1}: playing`)
    await playEntry(page, i === 4)
  }

  await expect(page.getByTestId('results-title')).toHaveText(
    /Brand master!|Sharp eye!|Getting there|Tough round/,
  )
  await expect(page.getByRole('list', { name: 'Your answers' }).getByRole('listitem')).toHaveCount(
    5,
  )
  const total = (await page.getByTestId('results-total').innerText()).split('/')[0]!.trim()

  await page.getByRole('button', { name: 'Share your result' }).click()
  await expect(page.getByRole('button', { name: 'Copied!' })).toBeVisible()
  // the clipboard may turn line ends into CRLF
  const text = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', '')
  const share = new RegExp(String.raw`^.+ #\d+ {2}${total}/5,000` + '\\n[🟩🟨🟥]{5}$', 'u')
  expect(text).toMatch(share)

  // reloading the page shows the same results, and Today offers them
  await page.goto('/play')
  await expect(page.getByTestId('results-total')).toContainText(total)
  await page.getByRole('button', { name: 'Back to today' }).click()
  await expect(page.getByRole('button', { name: "See today's result" })).toBeVisible()
})

test('leaving and returning resumes at the next entry', async ({ page }) => {
  await page.goto('/play')
  await playEntry(page, false)
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
  const second = await page.getByTestId('entry-name').innerText()

  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Leave this round?' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play today' })).toBeVisible()

  await page.getByRole('button', { name: 'Play today' }).click()
  await expect(page.getByTestId('entry-name')).toHaveText(second)
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
  await expect(page.getByTestId('score-chip')).not.toHaveText('')
})
