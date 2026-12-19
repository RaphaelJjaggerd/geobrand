import { expect, type APIRequestContext } from '@playwright/test'

/** Puts the preview on or off, and optionally the Round 1 date, through the test-only route: Admin has no way to do it. */
export async function setPreview(request: APIRequestContext, on: boolean, round1Date?: string) {
  const response = await request.post('/api/test/preview', { data: { on, round1Date } })
  expect(response.status()).toBe(204)
}
