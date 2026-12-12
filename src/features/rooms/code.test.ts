import { describe, expect, it } from 'vitest'

import { newCode, normalizeCode } from './code'
import { WORDS } from './words'

describe('room codes', () => {
  it('draw from at least 200 distinct words, as WORD-NN', () => {
    expect(new Set(WORDS).size).toBeGreaterThanOrEqual(200)
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^[A-Z]+-\d\d$/)
  })

  it('are read from what a player typed', () => {
    expect(normalizeCode(' lime - 42 ')).toBe('LIME-42')
  })
})
