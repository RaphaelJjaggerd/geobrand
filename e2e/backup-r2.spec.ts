// The Overview's last backup (PRD §3.9, §3.13), end to end: the fifth server has the R2 settings and
// `BACKUP_PREFIX=backup-`, pointing at the local S3-compatible store
// (`docker compose --profile r2 up -d --wait`). The host's scheduled backup is stood in for by an
// object put in the bucket; the Overview reads its time back through the storage interface.
import { expect, test } from '@playwright/test'

import { r2Settings, r2URL } from '../playwright.config'
import { r2Storage } from '../src/shared/platform/storage'
import { signInAsOwner } from './sign-in-as-owner'

test.use({ baseURL: r2URL })

test('the Overview shows when the newest backup landed in the bucket', async ({
  page,
  request,
}, testInfo) => {
  const bucket = r2Storage(r2Settings)
  const key = `backup-${testInfo.project.name}.sql.gz`
  const health = page.getByRole('definition').filter({ hasText: /UTC|No backup yet|Cannot read/ })
  await signInAsOwner(page, request)

  await page.goto('/admin')
  await expect(health).toHaveText('No backup yet')

  try {
    await bucket.put(key, { bytes: Uint8Array.from([1, 2, 3]), contentType: 'application/gzip' })
    await page.goto('/admin')
    const today = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    })
    await expect(health).toHaveText(new RegExp(`^${today}, \\d\\d:\\d\\d UTC$`))
  } finally {
    await bucket.remove(key)
  }
})
