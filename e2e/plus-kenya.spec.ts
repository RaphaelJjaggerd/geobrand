// The Plus page for a player in Kenya (PRD §3.7), end to end: the country comes from the request
// (the third server's DEV_IP_COUNTRY=KE), through the server function, to the page.
import { expect, test } from '@playwright/test'

import { kenyaURL } from '../playwright.config'
import { setFlag } from './set-flag'
import { signInAsOwner } from './sign-in-as-owner'

test.use({ baseURL: kenyaURL })

test('with the Paystack flag on, a player in Kenya sees Paystack first, and with it off Stripe only', async ({
  page,
  request,
  browser,
}) => {
  await signInAsOwner(page, request)
  try {
    await setFlag(page, 'Paystack', true)
    // a player is a fresh browser with no sign-in
    const player = await browser.newContext({ baseURL: kenyaURL })
    try {
      const view = await player.newPage()
      await view.goto('/plus')
      await expect(view.getByText('You pay on Paystack’s secure page.')).toBeVisible()
      await view.getByRole('button', { name: 'Pay with Stripe instead' }).click()
      await expect(view.getByText('You pay on Stripe’s secure page.')).toBeVisible()
    } finally {
      await player.close()
    }

    await setFlag(page, 'Paystack', false)
    const other = await browser.newContext({ baseURL: kenyaURL })
    try {
      const view = await other.newPage()
      await view.goto('/plus')
      await expect(view.getByText('You pay on Stripe’s secure page.')).toBeVisible()
      await expect(view.getByRole('button', { name: /instead$/ })).toHaveCount(0)
    } finally {
      await other.close()
    }
  } finally {
    await setFlag(page, 'Paystack', false)
  }
})
