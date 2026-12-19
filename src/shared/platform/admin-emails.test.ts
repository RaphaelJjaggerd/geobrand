import { describe, expect, it } from 'vitest'

import { adminEmails, roleFor } from './admin-emails'

describe('ADMIN_EMAILS', () => {
  it('reads a comma separated list, trimmed and lowercased', () => {
    expect(adminEmails(' Owner@Example.com , second@example.com,, ')).toEqual([
      'owner@example.com',
      'second@example.com',
    ])
  })

  it('is empty when the variable is missing or blank', () => {
    expect(adminEmails(undefined)).toEqual([])
    expect(adminEmails('  ')).toEqual([])
  })

  it('makes a listed address admin whatever its case', () => {
    expect(roleFor('OWNER@example.com', 'user', ['owner@example.com'])).toBe('admin')
  })

  it('leaves another address with the role it had', () => {
    expect(roleFor('player@example.com', 'user', ['owner@example.com'])).toBe('user')
    expect(roleFor('player@example.com', undefined, ['owner@example.com'])).toBeUndefined()
  })
})
