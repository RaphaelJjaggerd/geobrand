// Everything signed with `ROOMS_SECRET` (PRD §3.8): the tokens the browser takes to the rooms
// service, and the service's calls to the app. The secret is passed in, never read here.
import { createHmac, timingSafeEqual } from 'node:crypto'

import { z } from 'zod'

/** What a token carries, and nothing else: never entries. */
export const tokenPayload = z.object({
  room: z.int(),
  user: z.string(),
  nickname: z.string(),
  role: z.enum(['host', 'player']),
})
export type TokenPayload = z.infer<typeof tokenPayload>

const mac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest()

const same = (given: Buffer, expected: Buffer) =>
  given.length === expected.length && timingSafeEqual(given, expected)

export function signToken(payload: TokenPayload, secret: string) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${body}.${mac(secret, body).toString('base64url')}`
}

/** The payload of a token signed with `secret`, or null for anything else. */
export function readToken(token: string, secret: string): TokenPayload | null {
  const [body, signature, ...rest] = token.split('.')
  if (!body || !signature || rest.length > 0) return null
  if (!same(Buffer.from(signature, 'base64url'), mac(secret, body))) return null
  try {
    const parsed = tokenPayload.safeParse(JSON.parse(Buffer.from(body, 'base64url').toString()))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

const TOLERANCE_SECONDS = 300

/** The signature of a service-to-app call: its time, method and address (path and query). */
export const signCall = (secret: string, time: number, method: string, address: string) =>
  mac(secret, `${time}.${method.toUpperCase()}.${address}`).toString('hex')

/** Whether the call's headers sign it with `secret`, within five minutes of `now`. */
export function validCall(
  secret: string,
  call: { method: string; address: string; time: string | null; signature: string | null },
  now: Date,
) {
  const time = Number(call.time)
  if (!call.time || !Number.isFinite(time)) return false
  if (Math.abs(now.getTime() / 1000 - time) > TOLERANCE_SECONDS) return false
  const expected = mac(secret, `${time}.${call.method.toUpperCase()}.${call.address}`)
  return same(Buffer.from(call.signature ?? '', 'hex'), expected)
}
