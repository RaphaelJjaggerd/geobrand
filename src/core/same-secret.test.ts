import { expect, it } from 'vitest'

import { sameSecret } from './same-secret'

const bytes = (text: string) => Buffer.from(text)

it('accepts equal bytes', () => {
  expect(sameSecret(bytes('edge-s'), bytes('edge-s'))).toBe(true)
})

it('refuses a different length and a same-length near miss', () => {
  expect(sameSecret(bytes('edge'), bytes('edge-s'))).toBe(false)
  expect(sameSecret(bytes('edge-x'), bytes('edge-s'))).toBe(false)
})
