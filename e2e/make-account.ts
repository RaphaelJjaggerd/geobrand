import { expect, type APIRequestContext } from '@playwright/test'

/** Makes an account by signing in by magic link, apart from the page's own session. */
export async function makeAccount(request: APIRequestContext, email: string, origin: string) {
  const asked = await request.post('/api/auth/sign-in/magic-link', {
    data: { email, callbackURL: '/' },
    headers: { origin },
  })
  expect(asked.status()).toBe(200)
  const mail = await request.get(`/api/test/mail?to=${email}`)
  const { text } = (await mail.json()) as { text: string }
  await request.get(text.match(/https?:\/\/\S+/)![0])
}
