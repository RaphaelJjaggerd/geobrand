import { describe, expect, it } from 'vitest'

import { revealText } from './reveal-text'

const base = { lat: 0, lon: 0, c: 'United States', r: 'Oregon', city: 'Beaverton' }
const origin = { lat: 1, lon: 1, c: 'Japan', r: 'Tokyo', city: 'Tokyo' }
const scored = {
  answers: [base],
  grade: 'close' as const,
  km: 1234.6,
  matched: 'base' as const,
  timedOut: false,
}

describe('revealText', () => {
  it('names the answer, how far the pin was and how it did', () => {
    expect(revealText('brand', scored)).toEqual({
      status: 'Right country',
      from: 'From',
      place: 'Beaverton',
      region: 'Oregon, United States',
      away: '1,235 km away',
    })
  })

  it('says out of time and no pin when none counted', () => {
    const late = { ...scored, grade: 'bad' as const, km: null, matched: null, timedOut: true }

    expect(revealText('brand', late)).toMatchObject({ status: 'Out of time', away: 'No pin' })
  })

  it.each([
    ['base', 'Founded in Tokyo, based in', 'Beaverton'],
    ['origin', 'Based in Beaverton, founded in', 'Tokyo'],
  ] as const)('with two answers and %s matched, names that one', (matched, from, place) => {
    const two = { ...scored, answers: [base, origin], matched }

    expect(revealText('brand', two)).toMatchObject({ from, place })
  })

  it('does not repeat a region named like its city', () => {
    expect(revealText('athlete', { ...scored, answers: [origin] })).toMatchObject({
      from: 'Born in',
      region: 'Japan',
    })
  })

  it.each([
    [25, 'Spot on!'],
    [26, 'Right region!'],
  ])('in the right region %s km away says %s', (km, status) => {
    expect(revealText('brand', { ...scored, grade: 'good', km }).status).toBe(status)
  })
})
