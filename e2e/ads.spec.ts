// The rewarded ad hint (PRD §3.4, OQ12, OQ15) end to end, with the test ad provider and the ads flag on.
import { expect, test, type Page } from '@playwright/test'

import { makePlus } from './make-plus'
import { dropPin, lockButton } from './pin'
import { setFlagAsOwner } from './set-flag'

const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint', exact: true })

// the free hint on the first entry, then on to the second entry
async function spendFreeHint(page: Page) {
  await page.goto('/play')
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  await hintButton(page).click()
  await expect(page.getByTestId('hint')).toBeVisible()
  await dropPin(page)
  await lockButton(page).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')
}

test('a free player watches the test ad and gets the hint', async ({ page, browser }, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Ads', true)
  try {
    await spendFreeHint(page)
    // spend part of the entry's 30 s first, so a restart is told from the old deadline
    const timer = page.getByRole('timer', { name: 'Seconds left' })
    await expect(timer).toHaveText(/^(2[0-6]|1\d|\d)$/, { timeout: 15_000 })
    await hintButton(page).click()
    const sheet = page.getByRole('dialog', { name: 'Out of free hints' })
    await sheet.getByRole('button', { name: 'Watch a short ad for a hint' }).click()

    await expect(page.getByRole('dialog', { name: 'Test ad' })).toBeVisible()
    await expect(page.getByTestId('hint')).toHaveCount(0)
    // the test ad ends by itself and rewards
    await expect(page.getByTestId('hint')).toContainText(
      /^Hint: .+ This entry scores at most 500/,
      {
        timeout: 10_000,
      },
    )
    await expect(page.getByRole('dialog', { name: 'Test ad' })).toBeHidden()
    // the reward restarted the clock: a full 30 s, not what was left (D17)
    await expect(timer).toHaveText(/^(30|29)$/)
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Ads', false)
  }
})

test('closing the ad early gives no hint', async ({ page, browser }, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Ads', true)
  try {
    await spendFreeHint(page)
    await hintButton(page).click()
    await page.getByRole('button', { name: 'Watch a short ad for a hint' }).click()
    await page
      .getByRole('dialog', { name: 'Test ad' })
      .getByRole('button', { name: 'Close ad' })
      .click()

    await expect(page.getByRole('dialog', { name: 'Test ad' })).toBeHidden()
    await page.waitForTimeout(4000)
    await expect(page.getByTestId('hint')).toHaveCount(0)
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Ads', false)
  }
})

test('cancelling Leave keeps the ad and its hint; confirming Leave ends it', async ({
  page,
  browser,
}, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Ads', true)
  try {
    await spendFreeHint(page)
    await hintButton(page).click()
    await page.getByRole('button', { name: 'Watch a short ad for a hint' }).click()
    await expect(page.getByRole('dialog', { name: 'Test ad' })).toBeVisible()

    await page.getByRole('button', { name: 'Leave', exact: true }).click()
    const quit = page.getByRole('dialog', { name: 'Leave this round?' })
    await expect(quit).toBeVisible()
    await quit.getByRole('button', { name: 'Keep playing' }).click()
    await expect(page.getByTestId('hint')).toContainText(/^Hint: /, { timeout: 10_000 })

    // a second entry's ad, ended by a confirmed Leave: no hint, no second ad on return
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('3: playing')
    await hintButton(page).click()
    await page.getByRole('button', { name: 'Watch a short ad for a hint' }).click()
    await page.getByRole('button', { name: 'Leave', exact: true }).click()
    await page
      .getByRole('dialog', { name: 'Leave this round?' })
      .getByRole('button', { name: 'Leave', exact: true })
      .click()
    await expect(page).not.toHaveURL(/\/play/)
    await page.goto('/play')
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('3: playing')
    await expect(page.getByTestId('hint')).toHaveCount(0)
    await hintButton(page).click()
    // the sheet is open (its Go Plus button shows) and offers no second ad
    const sheet = page.getByRole('dialog', { name: 'Out of free hints' })
    await expect(sheet.getByRole('button', { name: 'Go Plus' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Watch a short ad for a hint' })).toHaveCount(0)
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Ads', false)
  }
})

test('a Plus player is never offered an ad', async ({ page, browser }, testInfo) => {
  await setFlagAsOwner(browser, testInfo, 'Ads', true)
  try {
    await page.goto('/play')
    await expect(page.getByTestId('entry-name')).not.toBeEmpty()
    await makePlus(page)
    await hintButton(page).click()
    await expect(page.getByTestId('hint')).toBeVisible()
    await dropPin(page)
    await lockButton(page).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('list', { name: 'Progress' })).toContainText('2: playing')

    // a second hint comes straight from Plus: no sheet, no ad
    await hintButton(page).click()
    await expect(page.getByTestId('hint')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Watch a short ad for a hint' })).toHaveCount(0)
  } finally {
    await setFlagAsOwner(browser, testInfo, 'Ads', false)
  }
})
