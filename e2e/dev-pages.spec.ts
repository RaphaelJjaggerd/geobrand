import { readdirSync } from 'node:fs'
import { sep } from 'node:path'

import { expect, test } from '@playwright/test'

import { liveURL } from '../playwright.config'

// every route file under src/routes/dev, so a new dev page is covered as it is added
const pages = readdirSync('src/routes/dev', { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx'))
  .map(
    (file) =>
      `/dev/${file
        .split(sep)
        .join('/')
        .replace(/(\/?index)?\.tsx$/, '')}`,
  )

test('every dev page answers 404 in production', async ({ request }) => {
  expect(pages).toContain('/dev/globe')
  for (const path of ['/dev', ...pages, '/DEV/globe', '/%64ev/globe']) {
    const res = await request.get(liveURL + path, { headers: { accept: 'text/html' } })

    expect(res.status(), path).toBe(404)
  }
})
