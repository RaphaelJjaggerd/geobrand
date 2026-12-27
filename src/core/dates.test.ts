import { describe, expect, it } from 'vitest'
import {
  addDays,
  daysBetween,
  isIsoDate,
  isLocalDate,
  isPastEverywhere,
  longDate,
} from './dates.ts'

describe('ISO dates', () => {
  it('adds days across month, year and leap day', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('counts days from the first date to the second', () => {
    expect(daysBetween('2026-01-01', '2026-06-30')).toBe(180)
    expect(daysBetween('2026-06-30', '2026-01-01')).toBe(-180)
  })

  it('accepts only real dates written as YYYY-MM-DD', () => {
    expect(isIsoDate('2026-12-09')).toBe(true)
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '2026-12-09T00:00:00Z', ''])
      expect(isIsoDate(bad)).toBe(false)
  })
})

describe('the local-date check', () => {
  // 11:00 UTC: it is the 8th at UTC−12 and the 10th at UTC+14
  const now = new Date('2026-12-09T11:00:00Z')

  it('accepts every date that exists somewhere on Earth now', () => {
    expect(isLocalDate('2026-12-08', now)).toBe(true) // UTC−12
    expect(isLocalDate('2026-12-09', now)).toBe(true)
    expect(isLocalDate('2026-12-10', now)).toBe(true) // UTC+14
  })

  it('rejects a date one past either end', () => {
    expect(isLocalDate('2026-12-07', now)).toBe(false)
    expect(isLocalDate('2026-12-11', now)).toBe(false)
  })

  it('moves the ends at the exact hour', () => {
    expect(isLocalDate('2026-12-08', new Date('2026-12-09T11:59:59Z'))).toBe(true)
    expect(isLocalDate('2026-12-08', new Date('2026-12-09T12:00:00Z'))).toBe(false)
    expect(isLocalDate('2026-12-10', new Date('2026-12-09T09:59:59Z'))).toBe(false)
    expect(isLocalDate('2026-12-10', new Date('2026-12-09T10:00:00Z'))).toBe(true)
  })

  it('rejects a string that is not a date', () => {
    // each sorts between the two ends, so only the format check can refuse it
    for (const bad of ['2026-12-09T00:00:00Z', '2026-12-09 ', '2026-12-09x'])
      expect(isLocalDate(bad, now)).toBe(false)
  })
})

describe('isPastEverywhere', () => {
  it('is true once the date has ended at UTC−12, and not a second before', () => {
    expect(isPastEverywhere('2026-03-09', new Date('2026-03-10T12:00:00Z'))).toBe(true)
    expect(isPastEverywhere('2026-03-09', new Date('2026-03-10T11:59:59Z'))).toBe(false)
  })
})

describe('longDate', () => {
  it('writes a calendar date as day, month name and year', () => {
    expect(longDate('2027-01-31')).toBe('31 January 2027')
    expect(longDate('2027-01-01')).toBe('1 January 2027')
  })
})
