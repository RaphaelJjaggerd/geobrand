import { describe, expect, it } from 'vitest'

import { isPlus, needsPlus, providerFor } from './plus'

const now = new Date('2026-03-10T12:00:00Z')
const until = (iso: string | null) => ({ activeUntil: iso === null ? null : new Date(iso) })

describe('isPlus', () => {
  it('is false with no entitlements', () => {
    expect(isPlus([], now)).toBe(false)
  })

  it('is true for a lifetime entitlement, which has no end', () => {
    expect(isPlus([until(null)], now)).toBe(true)
  })

  it('is true until the end of an entitlement, and false from that moment', () => {
    expect(isPlus([until('2026-03-10T12:00:01Z')], now)).toBe(true)
    expect(isPlus([until('2026-03-10T12:00:00Z')], now)).toBe(false)
  })

  it('is true when any one entitlement is still running', () => {
    expect(isPlus([until('2026-01-01T00:00:00Z'), until('2026-04-01T00:00:00Z')], now)).toBe(true)
  })
})

describe('needsPlus', () => {
  it('is false for a round 7 days old and true for one 8 days old', () => {
    expect(needsPlus('2026-03-03', '2026-03-10')).toBe(false)
    expect(needsPlus('2026-03-02', '2026-03-10')).toBe(true)
  })
})

describe('providerFor', () => {
  it.each(['KE', 'NG', 'GH', 'ZA'])('gives %s Paystack', (country) => {
    expect(providerFor(country)).toBe('paystack')
  })

  it('gives everyone else, and a player whose country is not known, Stripe', () => {
    expect(providerFor('US')).toBe('stripe')
    expect(providerFor('ke')).toBe('stripe')
    expect(providerFor(null)).toBe('stripe')
  })
})
