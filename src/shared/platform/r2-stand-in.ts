// Reads r2-stand-in.env: where the local S3-compatible store (docker compose --profile r2) is
// and the keys it was started with. For tests and the Playwright config, never the app. It
// reads the file from the working directory, the repo root.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { R2Settings } from './storage'

const read = () =>
  Object.fromEntries(
    readFileSync(path.resolve('r2-stand-in.env'), 'utf8')
      .split('\n')
      .filter((line) => line.includes('=') && !line.startsWith('#'))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  ) as Record<string, string>

/** The stand-in's settings; the bucket is the given one, or the smoke run's. */
export const standInSettings = (bucket?: string): R2Settings => {
  const env = read()
  return {
    endpoint: env.R2_ENDPOINT!,
    bucket: bucket ?? env.R2_BUCKET!,
    accessKeyId: env.R2_ACCESS_KEY_ID!,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
  }
}
