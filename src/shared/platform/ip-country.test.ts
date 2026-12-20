import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ipCountry } from './ip-country'

beforeEach(() => vi.stubEnv('EDGE_SECRET', 'edge-s'))
afterEach(() => vi.unstubAllEnvs())

const edge = (country: string) =>
  new Headers({ 'cf-ipcountry': country, 'x-edge-secret': 'edge-s' })

it('returns the development override', () => {
  vi.stubEnv('DEV_IP_COUNTRY', 'ke')
  expect(ipCountry(new Headers())).toBe('KE')
})

it.each(['', 'Kenya', '1A'])('returns nothing for the override %j', (value) => {
  vi.stubEnv('DEV_IP_COUNTRY', value)
  expect(ipCountry(new Headers())).toBeNull()
})

it('reads the country from the Cloudflare header on a request through the edge', () => {
  vi.stubEnv('DEV_IP_COUNTRY', '')
  expect(ipCountry(edge('KE'))).toBe('KE')
})

it('prefers the development override to the header', () => {
  vi.stubEnv('DEV_IP_COUNTRY', 'US')
  expect(ipCountry(edge('KE'))).toBe('US')
})

it.each(['XX', 'T1', 'Kenya', ''])('returns nothing for the header %j', (value) => {
  vi.stubEnv('DEV_IP_COUNTRY', '')
  expect(ipCountry(edge(value))).toBeNull()
})

it('ignores the country header without the edge secret, or with a wrong one', () => {
  vi.stubEnv('DEV_IP_COUNTRY', '')
  expect(ipCountry(new Headers({ 'cf-ipcountry': 'KE' }))).toBeNull()
  expect(ipCountry(new Headers({ 'cf-ipcountry': 'KE', 'x-edge-secret': 'guess' }))).toBeNull()
  expect(ipCountry(new Headers({ 'cf-ipcountry': 'KE', 'x-edge-secret': 'edge-x' }))).toBeNull()
})

it('trusts no header when EDGE_SECRET is not set', () => {
  vi.stubEnv('DEV_IP_COUNTRY', '')
  vi.stubEnv('EDGE_SECRET', '')
  expect(ipCountry(new Headers({ 'cf-ipcountry': 'KE', 'x-edge-secret': '' }))).toBeNull()
})
