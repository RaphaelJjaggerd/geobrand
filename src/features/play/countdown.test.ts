import { describe, expect, it } from 'vitest'

import { shortDate, untilNextRound } from './countdown'

// far from UTC, so a UTC-for-local mistake cannot pass on a UTC host
process.env.TZ = 'Pacific/Auckland'

describe('untilNextRound', () => {
  it('counts down to the next local midnight', () => {
    expect(untilNextRound(new Date(2026, 2, 10, 23, 59, 58))).toBe('00:00:02')
    expect(untilNextRound(new Date(2026, 2, 10, 12, 0, 0))).toBe('12:00:00')
    expect(untilNextRound(new Date(2026, 2, 10, 0, 0, 0))).toBe('24:00:00')
  })
})

describe('shortDate', () => {
  it('names the calendar day whatever the time zone', () => {
    expect(shortDate('2026-12-05')).toBe('Sat 5 Dec')
  })
})
