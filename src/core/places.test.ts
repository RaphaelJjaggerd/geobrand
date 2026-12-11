// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { loadGeo } from '../shared/geo/engine/load-file.ts'
import { buildPlaces, pickPlaces, scorePlace, type Place, type PlaceEntry } from './places.ts'

const geo = loadGeo()

const entry = (city: string, lat: number, lon: number, country: string, region: string) =>
  ({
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
  }) satisfies PlaceEntry

const kenyaEntries = Array.from({ length: 12 }, () =>
  entry('Nairobi', -1.2833, 36.8167, 'Kenya', 'Nairobi'),
)
const places = buildPlaces(kenyaEntries, geo)
const named = (kind: Place['kind'], name: string) =>
  places.find((p) => p.kind === kind && p.name === name)!

describe('scorePlace', () => {
  it('scores a pin inside Kenya 1,000 for the Kenya card', () => {
    // Mombasa, far from Kenya's centre
    const score = scorePlace(named('country', 'Kenya'), { lat: -4.05, lon: 39.67 }, false, geo)
    expect(score.pts).toBe(1000)
    expect(score.region).toBe(true)
  })

  it('scores 0 for a pin in the next country', () => {
    const score = scorePlace(named('country', 'Kenya'), { lat: 0.35, lon: 32.58 }, false, geo)
    expect(score.pts).toBe(0)
  })

  it('gives a region card no 25 km rule: a pin in another region, within 25 km of the answer, is under 1,000', () => {
    const region = places.find((p) => p.kind === 'region')!
    const answer = region.answers[0]!
    // walk east from the answer's point until the pin leaves its region
    let pin: { lat: number; lon: number } | undefined
    for (let step = 1; step <= 40 && !pin; step++) {
      const lon = answer.lon + step * 0.01
      if (geo.hit(answer.lat, lon)?.r !== answer.r) pin = { lat: answer.lat, lon }
    }
    expect(pin).toBeDefined()
    expect(geo.km(answer.lat, answer.lon, pin!.lat, pin!.lon)).toBeLessThan(25)
    expect(scorePlace(region, pin!, false, geo).pts).toBeLessThan(1000)
  })

  it('takes no hint on a country card, and caps a region card at 500', () => {
    const pin = { lat: -4.05, lon: 39.67 }
    expect(scorePlace(named('country', 'Kenya'), pin, true, geo).pts).toBe(1000)
    const region = places.find((p) => p.kind === 'region')!
    const inside = { lat: region.answers[0]!.lat, lon: region.answers[0]!.lon }
    expect(scorePlace(region, inside, false, geo).pts).toBe(1000)
    expect(scorePlace(region, inside, true, geo).pts).toBe(500)
  })

  it('scores a city by the 25 km rule', () => {
    const nairobi = named('city', 'Nairobi')
    expect(scorePlace(nairobi, { lat: -1.3, lon: 36.8 }, false, geo).pts).toBe(1000)
    expect(scorePlace(nairobi, { lat: -4.05, lon: 39.67 }, false, geo).pts).toBeLessThan(1000)
  })
})

describe('buildPlaces', () => {
  it('makes a country for every name, and regions only for a country with 12 entries', () => {
    expect(places.filter((p) => p.kind === 'country')).toHaveLength(geo.NAMES.length)
    const regionCountries = new Set(
      places.filter((p) => p.kind === 'region').flatMap((p) => p.answers.map((a) => a.c)),
    )
    expect([...regionCountries]).toEqual(['Kenya'])
    expect(buildPlaces(kenyaEntries.slice(1), geo).some((p) => p.kind === 'region')).toBe(false)
  })

  it('makes one city for a city used by many entries', () => {
    expect(places.filter((p) => p.kind === 'city')).toHaveLength(1)
  })
})

describe('pickPlaces', () => {
  it('picks 1 country, 2 regions, 2 cities, none twice', () => {
    const many = buildPlaces(
      [
        ...kenyaEntries,
        entry('Mombasa', -4.05, 39.67, 'Kenya', 'Mombasa'),
        entry('Kisumu', -0.09, 34.77, 'Kenya', 'Kisumu'),
      ],
      geo,
    )
    const picked = pickPlaces(many, Math.random)
    expect(picked.map((p) => p.kind)).toEqual(['country', 'region', 'region', 'city', 'city'])
    expect(new Set(picked.map((p) => `${p.kind}|${p.name}`)).size).toBe(5)
  })

  it('gives a short round, with no undefined, when a kind has too few places', () => {
    const none = buildPlaces([], geo)
    const picked = pickPlaces(none, Math.random)
    expect(picked.map((p) => p.kind)).toEqual(['country'])
    expect(picked.every((p) => p !== undefined)).toBe(true)
  })
})
