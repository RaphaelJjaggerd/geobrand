import { expect, test, type Locator, type Page } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner.ts'

/**
 * A value in the address bar longer than anything it could name goes back to a list
 * (docs/STANDARDS.md). `scripts/check-route-cases.ts` wants one call per page route with a
 * parameter, with `route` written as in the route's `createFileRoute`.
 */
export function longAddressGoesToList(
  route: string,
  list: { url: RegExp; shows: (page: Page) => Locator },
) {
  // `_name` segments are layouts and are not in the address
  const address = route.replace(/\/_[^/]*/g, '').replace(/\$\w*/g, 'x'.repeat(101))

  test(`an over-long ${route} address goes back to the list`, async ({ page, request }) => {
    await signInAsOwner(page, request)
    await page.goto(address)

    await expect(page).toHaveURL(list.url)
    await expect(list.shows(page)).toBeVisible()
  })
}
