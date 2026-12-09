import { describe, expect, it } from 'vitest'

import { parseCsv, toCsv } from './csv'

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
