import { describe, expect, it } from 'vitest'

import { readToken, signCall, signToken, validCall } from './rooms-signing'

const payload = { room: 7, user: 'u1', nickname: 'Bea', role: 'player' } as const
const now = new Date('2026-03-10T12:00:00Z')
const time = now.getTime() / 1000

describe('tokens', () => {
  it('read back with the secret that signed them, and only that', () => {
    const token = signToken(payload, 'one')
    expect(readToken(token, 'one')).toEqual(payload)
    expect(readToken(token, 'two')).toBeNull()
  })

  it('are refused when the body or the shape is altered', () => {
    const [body, signature] = signToken(payload, 'one').split('.')
    const other = Buffer.from(JSON.stringify({ ...payload, role: 'host' })).toString('base64url')
    expect(readToken(`${other}.${signature}`, 'one')).toBeNull()
    expect(readToken(`${body}`, 'one')).toBeNull()
    expect(readToken('not a token', 'one')).toBeNull()
  })
})

describe('calls', () => {
  const call = (signature: string | null, at = time) => ({
    method: 'GET',
    address: '/api/rooms/room?id=1',
    time: String(at),
    signature,
  })

  it('are valid when signed for their time, method and address', () => {
    const signature = signCall('s', time, 'GET', '/api/rooms/room?id=1')
    expect(validCall('s', call(signature), now)).toBe(true)
    expect(validCall('s', { ...call(signature), address: '/api/rooms/room?id=2' }, now)).toBe(false)
    expect(validCall('s', { ...call(signature), method: 'POST' }, now)).toBe(false)
    expect(validCall('s', call(null), now)).toBe(false)
    expect(validCall('s', { ...call(signature), time: null }, now)).toBe(false)
  })

  it('go stale after five minutes', () => {
    const old = time - 301
    expect(validCall('s', call(signCall('s', old, 'GET', '/api/rooms/room?id=1'), old), now)).toBe(
      false,
    )
  })
})
