import { afterEach, expect, it, vi } from 'vitest'

import { ipCountry } from './ip-country'

afterEach(() => vi.unstubAllEnvs())

it('returns the development override', () => {
  vi.stubEnv('DEV_IP_COUNTRY', 'ke')
  expect(ipCountry(new Headers())).toBe('KE')
})

it.each(['', 'Kenya', '1A'])('returns nothing for the override %j', (value) => {
  vi.stubEnv('DEV_IP_COUNTRY', value)
  expect(ipCountry(new Headers())).toBeNull()
})

it('reads the country from the Cloudflare header', () => {
  vi.stubEnv('DEV_IP_COUNTRY', '')
  expect(ipCountry(new Headers({ 'cf-ipcountry': 'KE' }))).toBe('KE')
})

it('prefers the development override to the header', () => {
  vi.stubEnv('DEV_IP_COUNTRY', 'US')
  expect(ipCountry(new Headers({ 'cf-ipcountry': 'KE' }))).toBe('US')
})

it.each(['XX', 'T1', 'Kenya', ''])('returns nothing for the header %j', (value) => {
  vi.stubEnv('DEV_IP_COUNTRY', '')
  expect(ipCountry(new Headers({ 'cf-ipcountry': value }))).toBeNull()
})
