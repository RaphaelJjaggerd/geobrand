import { describe, expect, it } from 'vitest'

import { kenyaDate, shortDate, untilGoLive, untilNextRound } from './countdown'

// far from UTC, so a UTC-for-local mistake cannot pass on a UTC host
process.env.TZ = 'Pacific/Auckland'

describe('untilNextRound', () => {
  it('counts down to the next local midnight', () => {
    expect(untilNextRound(new Date(2026, 2, 10, 23, 59, 58))).toBe('00:00:02')
    expect(untilNextRound(new Date(2026, 2, 10, 12, 0, 0))).toBe('12:00:00')
    expect(untilNextRound(new Date(2026, 2, 10, 0, 0, 0))).toBe('24:00:00')
  })
})

describe('untilGoLive', () => {
  const now = new Date('2026-12-20T10:00:00Z')

  it('counts days, hours and minutes to the instant', () => {
    expect(untilGoLive('2026-12-23T14:12:30Z', now)).toBe('3 days 4 h 12 min')
    expect(untilGoLive('2026-12-21T10:05:00Z', now)).toBe('1 day 0 h 5 min')
    expect(untilGoLive('2026-12-20T12:30:00Z', now)).toBe('2 h 30 min')
    expect(untilGoLive('2026-12-20T10:07:00Z', now)).toBe('7 min')
  })

  it('shows nothing under a minute, at the instant, or past it', () => {
    expect(untilGoLive('2026-12-20T10:00:59Z', now)).toBeNull()
    expect(untilGoLive('2026-12-20T10:00:00Z', now)).toBeNull()
    expect(untilGoLive('2026-12-19T10:00:00Z', now)).toBeNull()
  })
})

describe('kenyaDate', () => {
  // the host here is in Auckland, where both instants are already 1 January
  it('names the day in Kenya, on both sides of its midnight', () => {
    expect(kenyaDate('2026-12-31T21:00:00Z')).toBe('1 January 2027')
    expect(kenyaDate('2026-12-31T20:59:00Z')).toBe('31 December 2026')
  })
})

describe('shortDate', () => {
  it('names the calendar day whatever the time zone', () => {
    expect(shortDate('2026-12-05')).toBe('Sat 5 Dec')
  })
})
