// Logos on R2 storage (PRD §2 D22), end to end: the fifth server has the R2 settings, pointing at
// the local S3-compatible store (`docker compose --profile r2 up -d --wait`). The owner uploads a
// logo in the entry editor and `/api/logo/<entryId>` serves it from the bucket.
import { existsSync } from 'node:fs'

import { expect, test } from '@playwright/test'
import postgres from 'postgres'

import { r2Settings, r2URL } from '../playwright.config'
import { r2Storage } from '../src/shared/platform/storage'
import { signInAsOwner } from './sign-in-as-owner'

test.use({ baseURL: r2URL })

// a 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

test('an uploaded logo is kept in the bucket and served from it', async ({ page, request }) => {
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    const [entry] = await db`select id from entries where kind = 'brand' order by id limit 1`
    const id = entry!.id as number
    await db`update entries set logo_key = null, logo_hidden = false where id = ${id}`
    try {
      await signInAsOwner(page, request)
      await page.goto(`/admin/entry/${id}`)
      await page.getByTestId('logo-file').setInputFiles({
        name: 'logo.png',
        mimeType: 'image/png',
        buffer: PNG,
      })
      await expect(page.getByTestId('logo-state')).toHaveText('Uploaded logo')

      const served = await request.get(`/api/logo/${id}`)
      expect(served.status()).toBe(200)
      expect(served.headers()['content-type']).toBe('image/png')
      expect(Buffer.from(await served.body()).equals(PNG)).toBe(true)

      // the same file is in the bucket, read through the interface, and not on the server's disk
      const [row] = await db`select logo_key from entries where id = ${id}`
      const key = row!.logo_key as string
      const kept = await r2Storage(r2Settings).get(key)
      expect(kept && Buffer.from(kept.bytes).equals(PNG)).toBe(true)
      expect(existsSync(`.data/e2e-uploads/${key}`)).toBe(false)
    } finally {
      const [row] = await db`select logo_key from entries where id = ${id}`
      if (row?.logo_key) await r2Storage(r2Settings).remove(row.logo_key as string)
      await db`update entries set logo_key = null where id = ${id}`
    }
  } finally {
    await db.end()
  }
})
