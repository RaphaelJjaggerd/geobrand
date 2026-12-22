import { describe, expect, it } from 'vitest'

import { DEFAULT_LEGAL_TEXTS } from './legal'

describe('the privacy text', () => {
  it('names the ref cookie and the name kept on the account', () => {
    expect(DEFAULT_LEGAL_TEXTS.privacy).toContain('a cookie keeps that name for 30 days')
    expect(DEFAULT_LEGAL_TEXTS.privacy).toContain('is kept on your account and your rounds')
  })
})
