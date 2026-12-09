import { afterEach, expect, it, vi } from 'vitest'

import { now, setClockOffset } from './clock'

afterEach(() => {
  setClockOffset(0)
  vi.useRealTimers()
})

it('adds the offset to the real clock, which keeps running', () => {
  vi.useFakeTimers({ now: new Date('2026-03-10T12:00:00Z') })
  setClockOffset(31_000)
  expect(now().toISOString()).toBe('2026-03-10T12:00:31.000Z')

  vi.advanceTimersByTime(1000)
  expect(now().toISOString()).toBe('2026-03-10T12:00:32.000Z')
})
