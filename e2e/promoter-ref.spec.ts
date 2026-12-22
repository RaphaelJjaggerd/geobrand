import { expect, test } from '@playwright/test'
import postgres from 'postgres'

// PRD §3.15: a promoter link opened by someone the game already knows. Their account has no ref, so
// the browser's cookie is the only thing that can mark the round.
test('a guest who then opens a ?ref= link has it on the round they start', async ({
  page,
}, testInfo) => {
  // the phone and web runs share the database: each has its own ref
  const ref = `e2e-play-${testInfo.project.name}-${Date.now().toString(36)}`.toLowerCase()
  const db = postgres(process.env.DATABASE_URL!, { max: 1 })
  try {
    const guest = page.waitForResponse('**/api/auth/sign-in/anonymous')
    await page.goto('/')
    expect((await guest).ok()).toBe(true)

    await page.goto(`/?ref=${ref}`)
    await page.getByRole('button', { name: 'Play today' }).click()

    const marked = () =>
      db`select u.is_anonymous, u.ref as account_ref
        from plays p join "user" u on u.id = p.user_id where p.ref = ${ref}`
    await expect
      .poll(async () => [...(await marked())])
      .toEqual([{ is_anonymous: true, account_ref: null }])
  } finally {
    await db.end()
  }
})
