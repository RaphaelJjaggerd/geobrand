// The one constant-time compare for secrets and signatures: equal length first (timingSafeEqual
// throws otherwise), then the bytes.
import { timingSafeEqual } from 'node:crypto'

export const sameSecret = (given: Buffer, expected: Buffer): boolean =>
  given.length === expected.length && timingSafeEqual(given, expected)
