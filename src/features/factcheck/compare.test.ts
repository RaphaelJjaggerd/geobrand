import { describe, expect, it } from 'vitest'

import { compare, domainOf, isoOf, parseFacts } from './compare'

describe('compare helpers', () => {
  it('names a country by its ISO code, with the aliases the entries use', () => {
    expect(isoOf('Kenya')).toBe('KE')
    expect(isoOf('Ivory Coast')).toBe('CI')
    expect(isoOf('Nowhere')).toBeUndefined()
  })

  it('reduces an official website to its domain, and refuses what is not a web address', () => {
    expect(domainOf('https://www.Acme.example/en/')).toBe('acme.example')
    expect(domainOf('ftp://acme.example')).toBeUndefined()
    expect(domainOf('not a url')).toBeUndefined()
  })

  it('adds no year for a date that Wikidata marks as unknown value', () => {
    const by = parseFacts([
      {
        item: { value: 'http://www.wikidata.org/entity/Q1' },
        date: { value: 'http://www.wikidata.org/.well-known/genid/abc' },
      },
    ])
    expect([...by.Q1!.years]).toEqual([])
  })

  it('reports a country difference when the city matches but the country does not', () => {
    const e = { kind: 'brand' as const, year: 1990, city: 'X', lat: 1, lon: 1, country: 'Kenya' }
    const item = {
      id: 'Q1',
      human: false,
      years: new Set([1990]),
      websites: [],
      places: [{ prop: 'P159', name: 'X', lat: 1, lon: 1, iso: 'DE' }],
    }
    expect(compare(e, item).map((f) => f.check)).toEqual(['city country'])
    expect(compare({ ...e, country: 'Germany' }, item)).toEqual([])
  })
})
