import type { Page } from '@playwright/test'
import postgres from 'postgres'

/** Gives the page's signed-in guest a lifetime Plus by hand (an `admin` entitlement). */
export async function makePlus(page: Page) {
  const response = await page.request.get('/api/auth/get-session')
  const session = (await response.json()) as { user: { id: string } }
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    await db`insert into entitlements (user_id, kind, provider) values (${session.user.id}, 'lifetime', 'admin')`
  } finally {
    await db.end()
  }
}
