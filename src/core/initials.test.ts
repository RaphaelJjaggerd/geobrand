import { describe, expect, it } from 'vitest'

import { initialsOf } from './initials'

describe('initialsOf', () => {
  it('takes the first letters of the first two words', () => {
    expect(initialsOf('Coca-Cola Company Ltd')).toBe('CC')
    expect(initialsOf('Eliud Kipchoge')).toBe('EK')
  })
  it('takes two letters of a single word', () => {
    expect(initialsOf('Safaricom')).toBe('SA')
  })
  it('skips punctuation and keeps accented letters', () => {
    expect(initialsOf('  (Núñez)  Darwin ')).toBe('ND')
  })
  it('is empty for a name with no letters', () => {
    expect(initialsOf('!!!')).toBe('')
  })
})
