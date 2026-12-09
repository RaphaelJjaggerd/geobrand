import { describe, expect, it } from 'vitest'

import { parseCsv, parseCsvRows, toCsv } from './csv'

describe('csv', () => {
  it('reads quotes, doubled quotes, commas and line breaks inside a field', () => {
    expect(parseCsv('a,"b,""c""",d\r\n"x\ny",,z\n')).toEqual([
      ['a', 'b,"c"', 'd'],
      ['x\ny', '', 'z'],
    ])
  })

  it('skips a byte order mark and blank lines', () => {
    expect(parseCsv('﻿a,b\n\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('says which line each row starts on, past blank lines and line breaks in quotes', () => {
    const rows = parseCsvRows('h1,h2\n\n"a\nb",1\r\n\r\nc,2\n')
    expect(rows.map((r) => r.line)).toEqual([1, 3, 6])
  })

  it('quotes a field that has a comma but no quote', () => {
    expect(toCsv(['a'], [['Banks, insurance']])).toBe('a\n"Banks, insurance"\n')
  })

  it('refuses a quote that never closes', () => {
    expect(() => parseCsv('a,"b')).toThrow('never closed')
  })

  it('writes what it reads', () => {
    const rows = [['Say "hi", then', 'two\nlines', null, 3]]
    expect(parseCsv(toCsv(['a', 'b', 'c', 'd'], rows))).toEqual([
      ['a', 'b', 'c', 'd'],
      ['Say "hi", then', 'two\nlines', '', '3'],
    ])
  })
})
