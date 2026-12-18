import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetMessages, lastMessage, mail, messagesTo } from './mail'

beforeEach(() => {
  forgetMessages()
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('local mail', () => {
  it('keeps the last message per address, whatever its case', async () => {
    await mail().send({ to: 'Ann@Example.com', subject: 'one', text: 'a' })
    await mail().send({ to: 'ann@example.com', subject: 'two', text: 'b' })
    await mail().send({ to: 'bob@example.com', subject: 'three', text: 'c' })

    expect(lastMessage('ANN@example.com')?.subject).toBe('two')
    expect(lastMessage('bob@example.com')?.subject).toBe('three')
  })

  it('has nothing for an address that was sent none', () => {
    expect(lastMessage('nobody@example.com')).toBeUndefined()
  })

  it('keeps only the newest 500 messages', async () => {
    for (let i = 0; i < 501; i++) {
      await mail().send({ to: 'ann@example.com', subject: `m${i}`, text: 'x' })
    }

    expect(messagesTo('ann@example.com')).toHaveLength(500)
    expect(messagesTo('ann@example.com')[0]?.subject).toBe('m1')
    expect(lastMessage('ann@example.com')?.subject).toBe('m500')
  })

  it('prints the message to the console', async () => {
    await mail().send({ to: 'ann@example.com', subject: 'Sign in', text: 'http://link' })

    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('http://link'))
  })
})

describe('Resend mail', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('logs and throws when Resend cannot be reached', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_key')
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      mail().send({ to: 'ann@example.com', subject: 'Sign in', text: 'http://link' }),
    ).rejects.toThrow('fetch failed')
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('fetch failed'))
  })
})
