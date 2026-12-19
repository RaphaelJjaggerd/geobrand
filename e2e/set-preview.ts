import { expect, type APIRequestContext } from '@playwright/test'

type Extra = {
  round1Date?: string
  /** An ISO instant sets the go-live time, null clears it. */
  goLiveAt?: string | null
  /** A number sets the go-live sign-up count, null clears it. */
  goLiveSignups?: number | null
}

/** Puts the preview on or off, and optionally the Round 1 date and go-live conditions, through the test-only route: Admin has no way to do it. */
export async function setPreview(
  request: APIRequestContext,
  on: boolean,
  extra: Extra | string = {},
) {
  const more = typeof extra === 'string' ? { round1Date: extra } : extra
  const response = await request.post('/api/test/preview', { data: { on, ...more } })
  expect(response.status()).toBe(204)
}
