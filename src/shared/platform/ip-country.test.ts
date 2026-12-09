import { afterEach, expect, it, vi } from 'vitest'

import { ipCountry } from './ip-country'

afterEach(() => vi.unstubAllEnvs())

it('returns the development override', () => {
  vi.stubEnv('DEV_IP_COUNTRY', 'ke')
  expect(ipCountry(new Headers())).toBe('KE')
})

it.each(['', 'Kenya', '1A'])('returns nothing for %j', (value) => {
  vi.stubEnv('DEV_IP_COUNTRY', value)
  expect(ipCountry(new Headers())).toBeNull()
})
