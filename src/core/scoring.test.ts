// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { loadGeo } from '../shared/geo/engine/load-file.ts'
import {
  answers,
  countries,
  grade,
  isTimedOut,
  scoreGuess,
  shareText,
  title,
  type ScoredEntry,
} from './scoring.ts'

const geo = loadGeo()

const brand = (
  city: string,
  lat: number,
  lon: number,
  country: string,
  region: string,
): ScoredEntry => ({
  kind: 'brand',
  city,
  lat,
  lon,
  country,
  region,
  originCity: null,
  originLat: null,
  originLon: null,
  originCountry: null,
  originRegion: null,
})

const cocaCola = brand('Atlanta', 33.749, -84.38798, 'United States', 'Georgia')
const nintendo = brand('Kyoto', 35.02107, 135.75385, 'Japan', 'Kyoto Prefecture')
const skoda = brand('Mladá Boleslav', 50.41135, 14.90318, 'Czechia', 'Central Bohemian')
const superBock = brand('Matosinhos', 41.18207, -8.68908, 'Portugal', 'Porto')
const danone: ScoredEntry = {
  ...brand('Paris', 48.85341, 2.3488, 'France', 'Paris'),
  originCity: 'Barcelona',
  originLat: 41.38879,
  originLon: 2.15899,
  originCountry: 'Spain',
  originRegion: 'Barcelona',
}

const at = (lat: number, lon: number) => ({ lat, lon })
const score = (entry: ScoredEntry, lat: number, lon: number, hinted = false) =>
  scoreGuess(entry, at(lat, lon), hinted, geo)

describe('S2 fixtures', () => {
  it('gives 500 for Atlanta, hinted', () => {
    expect(score(cocaCola, 33.75, -84.39, true).pts).toBe(500)
  })

  it('gives 500 for Kyoto, hinted', () => {
    expect(score(nintendo, 35.01, 135.76, true).pts).toBe(500)
  })

  it('gives 0 for Seoul on a Japanese brand', () => {
    expect(score(nintendo, 37.5, 127.0)).toMatchObject({ pts: 0, country: false })
  })

  it('gives 900 to 990 for Prague on a Czech brand', () => {
    const result = score(skoda, 50.08, 14.43)
    expect(result).toMatchObject({ country: true, region: false })
    expect(result.pts).toBeGreaterThanOrEqual(900)
    expect(result.pts).toBeLessThanOrEqual(990)
  })

  it('gives 1,000 for Porto on Super Bock', () => {
    expect(score(superBock, 41.18, -8.69).pts).toBe(1000)
  })
})

describe('scoring one answer', () => {
  const sea = { hit: () => null, km: geo.km }

  it('counts a pin within 25 km as the right region, whatever is under it', () => {
    // 0.224 degrees of latitude is 24.9 km
    const result = scoreGuess(superBock, at(41.18207 + 0.224, -8.68908), false, sea)
    expect(result).toMatchObject({ pts: 1000, country: true, region: true })
  })

  it('does not count a pin just past 25 km at sea', () => {
    // 0.226 degrees of latitude is 25.1 km
    const result = scoreGuess(superBock, at(41.18207 + 0.226, -8.68908), false, sea)
    expect(result).toMatchObject({ pts: 0, country: false, region: false })
  })

  it('gives 1,000 for the right region far from the city', () => {
    const result = score(cocaCola, 31.58, -84.16) // Albany, Georgia
    expect(result.km).toBeGreaterThan(200)
    expect(result).toMatchObject({ pts: 1000, region: true })
  })

  it('never gives less than 100 for the right country', () => {
    expect(score(cocaCola, 64.84, -147.72).pts).toBe(100) // Fairbanks, Alaska
  })

  it('gives 0 with no distance for no pin', () => {
    expect(scoreGuess(superBock, null, false, geo)).toEqual({
      pts: 0,
      km: null,
      country: false,
      region: false,
      ai: 0,
    })
  })

  it('leaves a hinted score under the cap as it is', () => {
    expect(score(cocaCola, 64.84, -147.72, true).pts).toBe(100)
  })
})

describe('two answers', () => {
  it('scores Danone pinned at Perpignan against Paris', () => {
    expect(score(danone, 42.6986, 2.8956)).toMatchObject({ pts: 633, ai: 0 })
  })

  it('takes the founding place when it scores better', () => {
    expect(score(danone, 41.39, 2.16)).toMatchObject({ pts: 1000, ai: 1 })
  })

  it('breaks a tie by the shorter distance', () => {
    // Marrakesh scores 0 for both, and Barcelona is nearer than Paris
    const result = score(danone, 31.63, -8.0)
    expect(result).toMatchObject({ pts: 0, ai: 1 })
    expect(result.km).toBeCloseTo(geo.km(31.63, -8.0, 41.38879, 2.15899), 6)
  })

  it('counts only the birthplace for an athlete', () => {
    expect(answers({ ...danone, kind: 'athlete' })).toHaveLength(1)
  })
})

describe('timing', () => {
  const shownAt = new Date('2026-12-09T12:00:00.000Z')
  const after = (ms: number) => new Date(shownAt.getTime() + ms)

  it('accepts a guess at 30 s plus 3 s of grace', () => {
    expect(isTimedOut(shownAt, after(33_000), 30_000)).toBe(false)
  })

  it('times out a guess after that', () => {
    expect(isTimedOut(shownAt, after(33_001), 30_000)).toBe(true)
  })

  it('uses the timer it is given', () => {
    expect(isTimedOut(shownAt, after(23_000), 20_000)).toBe(false)
    expect(isTimedOut(shownAt, after(23_001), 20_000)).toBe(true)
    expect(isTimedOut(shownAt, after(40_000), 45_000)).toBe(false)
  })
})

describe('result words', () => {
  it('names every right country once', () => {
    expect(countries(danone)).toBe('France or Spain')
    expect(countries({ ...danone, originCountry: 'France' })).toBe('France')
  })

  it('grades region, country and miss', () => {
    expect(grade({ country: true, region: true })).toBe('good')
    expect(grade({ country: true, region: false })).toBe('close')
    expect(grade({ country: false, region: false })).toBe('bad')
  })

  it.each([
    [4500, 'Brand master!'],
    [4499, 'Sharp eye!'],
    [3200, 'Sharp eye!'],
    [3199, 'Getting there'],
    [1800, 'Getting there'],
    [1799, 'Tough round'],
  ])('titles a total of %i', (total, words) => {
    expect(title(total)).toBe(words)
  })
})

describe('shareText', () => {
  it('is the name, round and total, then a square per entry', () => {
    expect(shareText('GeoBrand', 12, 4100, ['good', 'close', 'bad', 'good', 'good'])).toBe(
      'GeoBrand #12  4,100/5,000\n🟩🟨🟥🟩🟩',
    )
  })
})

it('says "Preview" in the share text of a round with no number', () => {
  expect(shareText('GeoBrand', 'Preview', 4100, ['good'])).toBe('GeoBrand Preview  4,100/5,000\n🟩')
})
