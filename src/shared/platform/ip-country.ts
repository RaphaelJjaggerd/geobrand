// The player's country by IP, as two letters (PRD §3.7, §3.13). Locally it is
// the DEV_IP_COUNTRY override; behind Cloudflare it is the CF-IPCountry header.
// Cloudflare sends XX for an unknown country and T1 for Tor: neither is a country.
//
// Anyone can send CF-IPCountry to the origin directly, so the header counts only on a request
// that carries the edge secret: a Cloudflare Transform Rule (see cloudflare.ts) sets
// X-Edge-Secret to EDGE_SECRET on every request that passes through it, replacing any value
// the client sent. With EDGE_SECRET unset nothing is trusted.
import { timingSafeEqual } from 'node:crypto'

import { secret } from './secrets'

export type IpCountry = (headers: Headers) => string | null

const TWO_LETTERS = /^[A-Z]{2}$/

export const EDGE_SECRET_HEADER = 'x-edge-secret'

const country = (value: string | null | undefined): string | null => {
  const code = value?.trim().toUpperCase()
  return code && code !== 'XX' && TWO_LETTERS.test(code) ? code : null
}

const throughEdge = (headers: Headers): boolean => {
  const expected = secret('EDGE_SECRET')
  const given = headers.get(EDGE_SECRET_HEADER)
  if (expected === undefined || given === null) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export const ipCountry: IpCountry = (headers) =>
  country(process.env.DEV_IP_COUNTRY) ??
  (throughEdge(headers) ? country(headers.get('cf-ipcountry')) : null)
