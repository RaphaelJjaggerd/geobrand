// The Admin link on player pages (PRD §3.9), on a phone and on the web.
import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'

import { open, signInByLink } from './sign-in-by-link'
import { signInAsOwner } from './sign-in-as-owner'

// with a header of their own, inside the app shell, with neither, and the play screen (not
// /practice, which runs out after three rounds a day and goes to /plus)
const pages = ['/', '/archive', '/stats', '/challenges', '/plus', '/rooms', '/privacy', '/play']

const link = (page: Page) => page.getByRole('link', { name: 'Admin', exact: true })

/** Forgets the account's plays: the database is kept between runs, and a finished round has no play screen. */
async function forgetPlays(email: string) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`delete from plays using "user" where plays.user_id = "user".id and "user".email = ${email}`
  } finally {
    await db.end()
  }
}

/** Opens a page and waits until it has been told whether to draw the link. */
async function visit(page: Page, url: string) {
  const told = page.waitForResponse('**/api/admin-link')
  await page.goto(url)
  await (await told).finished()
  await page.waitForLoadState('networkidle')
  if (url === '/play') await expect(page.getByTestId('entry-name')).toBeVisible()
  // not sent elsewhere
  await expect(page).toHaveURL(url)
}

/** The buttons and links that the Admin tab lies on top of. */
const covered = (page: Page) =>
  link(page).evaluate((tab) => {
    const a = tab.getBoundingClientRect()
    return [...document.querySelectorAll('button, a, input, select')]
      .filter((other) => other !== tab && other.checkVisibility({ visibilityProperty: true }))
      .filter((other) => {
        const b = other.getBoundingClientRect()
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      })
      .map((other) => other.outerHTML.slice(0, 120))
  })

test('an admin has a link to Admin on every player page', async ({ page, request }, testInfo) => {
  await signInAsOwner(page, request)
  await forgetPlays('owner@example.com')
  // Admin has its own menu
  await expect(link(page)).toHaveCount(0)

  for (const url of pages) {
    await visit(page, url)
    await expect(link(page), url).toBeVisible()
    expect(await covered(page), url).toEqual([])
    const name = url.slice(1) || 'today'
    await page.screenshot({ path: `Logs/screens/${testInfo.project.name}-admin-link-${name}.png` })
  }

  await visit(page, '/')
  await link(page).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
})

test('a player, a guest and a signed-out visitor have no link', async ({
  page,
  request,
}, testInfo) => {
  // a new visitor, who becomes a guest on this page; signed out is the integration test's case
  await visit(page, '/')
  await expect(link(page)).toHaveCount(0)
  // a guest from here on
  await visit(page, '/stats')
  await expect(link(page)).toHaveCount(0)

  await open(page)
  await page.getByTestId('account-chip').getByRole('button').click()
  const player = `no-admin-link-${testInfo.project.name}@example.com`
  await signInByLink(page, request, player)
  await forgetPlays(player)
  for (const url of pages) {
    await visit(page, url)
    await expect(link(page), url).toHaveCount(0)
  }
})
