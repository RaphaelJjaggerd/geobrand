import { expect, test, type Locator, type Page } from '@playwright/test'

import { signInAsOwner } from './sign-in-as-owner'

/**
 * A search value that is not valid ignores itself or goes back to the screen's normal state, never
 * to the bare error page (docs/STANDARDS.md). `scripts/check-route-cases.ts` wants one call per
 * page route with `validateSearch`, with `route` written as in the route's `createFileRoute`.
 */
export function invalidSearchShowsNormalState(
  route: string,
  opened: { search: string; shows: (page: Page) => Locator },
) {
  // `_name` segments are layouts and are not in the address
  const address = route.replace(/\/_[^/]*/g, '')

  test(`${route} opened with an invalid search value shows its normal state`, async ({
    page,
    request,
  }) => {
    if (address.startsWith('/admin')) await signInAsOwner(page, request)
    await page.goto(`${address}?${opened.search}`)

    await expect(opened.shows(page)).toBeVisible()
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  })
}
