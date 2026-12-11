import type { Page } from '@playwright/test'
import postgres from 'postgres'

/**
 * Gives the page's signed-in guest a lifetime Plus by hand (an `admin` entitlement), or with
 * `subscriber`, a running Stripe subscription (what the Plus page's "Manage subscription"
 * button looks for).
 */
export async function makePlus(page: Page, { subscriber = false } = {}) {
  const response = await page.request.get('/api/auth/get-session')
  const session = (await response.json()) as { user: { id: string } }
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    if (subscriber)
      await db`insert into entitlements (user_id, kind, provider, provider_ref, active_until)
        values (${session.user.id}, 'monthly', 'stripe', ${'sub_e2e_' + session.user.id}, now() + interval '20 days')`
    else
      await db`insert into entitlements (user_id, kind, provider) values (${session.user.id}, 'lifetime', 'admin')`
  } finally {
    await db.end()
  }
}
