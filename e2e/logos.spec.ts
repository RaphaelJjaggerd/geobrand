// Logos (PRD §3.5, D24), with no LOGO_DEV_TOKEN: the owner uploads a logo for a brand in
// today's round; the play card shows it, and shows initials for every other entry.
import { expect, test, type Page } from '@playwright/test'
import postgres from 'postgres'

import { localDate } from '../src/features/play/local-date'
import { signInAsOwner } from './sign-in-as-owner'

// a 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

async function roundEntries() {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    const [round] = await db`select entry_ids from rounds where date = ${localDate()}`
    const rows = await db`select id, name, kind from entries where id = any(${round!.entry_ids})`
    return rows as unknown as { id: number; name: string; kind: string }[]
  } finally {
    await db.end()
  }
}

async function clearLogos(ids: number[]) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`update entries set logo_key = null, logo_hidden = false, domain = null where id = any(${ids})`
  } finally {
    await db.end()
  }
}

async function playEntry(page: Page, last: boolean) {
  await expect(async () => {
    await page.locator('.globe').click()
    await expect(page.getByRole('button', { name: 'Lock it in' })).toBeEnabled({ timeout: 500 })
  }).toPass()
  await page.getByRole('button', { name: 'Lock it in' }).click()
  await page.getByRole('button', { name: last ? 'See results' : 'Next' }).click()
}

test('the play card shows an uploaded logo, and initials for a brand without one', async ({
  page,
  request,
}) => {
  const entries = await roundEntries()
  const withLogo = entries.find((e) => e.kind === 'brand')!
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  let other: { id: number }
  try {
    // a brand with a domain but no upload: without a token logo.dev is never asked.
    // Taken from the whole catalog, so the check never depends on today's round.
    const [found] =
      await db`select id from entries where kind = 'brand' and id <> ${withLogo.id} order by id limit 1`
    if (!found) throw new Error('The catalog needs a second brand for this check')
    other = { id: found.id as number }
    await clearLogos([...entries.map((e) => e.id), other.id])
    await db`update entries set domain = 'safaricom.co.ke' where id = ${other.id}`
  } finally {
    await db.end()
  }
  const ids = [...entries.map((e) => e.id), other.id]

  try {
    await signInAsOwner(page, request)
    await page.goto(`/admin/entry/${withLogo.id}`)
    await page.getByTestId('logo-file').setInputFiles({
      name: 'logo.png',
      mimeType: 'image/png',
      buffer: PNG,
    })
    await expect(page.getByTestId('logo-state')).toHaveText('Uploaded logo')

    expect((await request.get(`/api/logo/${withLogo.id}`)).status()).toBe(200)
    expect((await request.get(`/api/logo/${other.id}`)).status()).toBe(404)

    // a full page load of a brand with no logo: the preview settles on the initials note
    await page.goto(`/admin/entry/${other.id}`)
    await expect(page.getByTestId('logo-state')).toHaveText('No logo: players see the initials')
    await page.goto(`/admin/entry/${withLogo.id}`)
    await expect(page.getByTestId('logo-state')).toHaveText('Uploaded logo')

    // the same browser, as a new guest
    await page.context().clearCookies()
    await page.goto('/play')
    let seen = 0
    let previous = ''
    for (let i = 0; i < 5; i++) {
      // after Next, the old entry's name shows until the new one arrives
      await expect(page.getByTestId('entry-name')).not.toHaveText(previous)
      const name = await page.getByTestId('entry-name').innerText()
      if (name === withLogo.name) {
        await expect(page.getByTestId('entry-logo')).toBeVisible()
        await expect(page.getByTestId('entry-initials')).toHaveCount(0)
        seen++
      } else {
        await expect(page.getByTestId('entry-initials')).toBeVisible()
        await expect(page.getByTestId('entry-logo')).toHaveCount(0)
      }
      previous = name
      await playEntry(page, i === 4)
    }
    expect(seen).toBe(1)
  } finally {
    await clearLogos(ids)
  }
})
