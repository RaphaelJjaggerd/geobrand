// Brand logos on phone browsers (9B.5, PRD §3.12): WebKit as on an iPhone and Chromium as on a
// Samsung with Chrome. Every entry of today's round shows its logo (the image loaded with a
// natural width above 0) or the designed initials; with no LOGO_DEV_TOKEN, uploads are the logos.
import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { localDate } from '../src/features/play/local-date'
import { signInAsOwner } from './sign-in-as-owner'

// a 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

type Row = { id: number; name: string; kind: string }

async function withDb<T>(use: (db: postgres.Sql) => Promise<T>) {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    return await use(db)
  } finally {
    await db.end()
  }
}

test('every entry of a round shows its logo or its initials on a phone browser', async ({
  page,
  request,
}) => {
  const entries = await withDb(async (db) => {
    const [round] = await db`select entry_ids from rounds where date = ${localDate()}`
    return (await db`select id, name, kind from entries where id = any(${round!.entry_ids})`) as unknown as Row[]
  })
  const brands = entries.filter((e) => e.kind === 'brand')
  expect(brands.length).toBeGreaterThan(0)
  const ids = entries.map((e) => e.id)
  const clear = () =>
    withDb(
      (db) => db`update entries set logo_key = null, logo_hidden = false where id = any(${ids})`,
    )
  await clear()

  try {
    await signInAsOwner(page, request)
    for (const brand of brands) {
      await page.goto(`/admin/entry/${brand.id}`)
      await page.waitForLoadState('networkidle')
      await page.getByTestId('logo-file').setInputFiles({
        name: 'logo.png',
        mimeType: 'image/png',
        buffer: PNG,
      })
      await expect(page.getByTestId('logo-state')).toHaveText('Uploaded logo')
    }

    await page.context().clearCookies()
    await page.goto('/play')
    let previous = ''
    for (let i = 0; i < entries.length; i++) {
      await expect(page.getByTestId('entry-name')).not.toHaveText(previous)
      const name = await page.getByTestId('entry-name').innerText()
      const entry = entries.find((e) => e.name === name)!
      if (entry.kind === 'brand') {
        const logo = page.getByTestId('entry-logo')
        await expect(logo).toBeVisible()
        await expect
          .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBeGreaterThan(0)
      } else {
        await expect(page.getByTestId('entry-initials')).toBeVisible()
      }
      previous = name
      await expect(async () => {
        await page.locator('.globe').click()
        await expect(page.getByRole('button', { name: 'Lock it in' })).toBeEnabled({ timeout: 500 })
      }).toPass()
      await page.getByRole('button', { name: 'Lock it in' }).click()
      await page
        .getByRole('button', { name: i === entries.length - 1 ? 'See results' : 'Next' })
        .click()
    }
  } finally {
    await clear()
  }
})
