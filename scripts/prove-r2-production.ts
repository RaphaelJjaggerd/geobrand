// Proves the production R2 settings serve a logo (card 10.4), on a local production build.
// Run once after `pnpm build`, with the smoke database ready (scripts/smoke.sh creates it):
//   DATABASE_URL=<smoke url> node --env-file=.env scripts/prove-r2-production.ts
// It puts one logo through the storage interface, reads it back through `/api/logo/<id>` on the
// built server, then deletes it and prints only pass or fail lines, never a setting.
import { spawn } from 'node:child_process'

import postgres from 'postgres'

import { secret } from '../src/shared/platform/secrets.ts'
import { r2Storage } from '../src/shared/platform/storage.ts'

const need = (name: string) => {
  const value = secret(name)
  if (!value) throw new Error(`${name} is not set`)
  return value
}
const settings = {
  endpoint: need('R2_ENDPOINT'),
  bucket: need('R2_BUCKET'),
  accessKeyId: need('R2_ACCESS_KEY_ID'),
  secretAccessKey: need('R2_SECRET_ACCESS_KEY'),
}
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const port = 3110
const key = `prove-10-4-${Date.now()}.png`
const storage = r2Storage(settings)
const db = postgres(need('DATABASE_URL'), { max: 1 })
const [entry] = await db`select id from entries where kind = 'brand' order by id limit 1`
const id = entry!.id as number

const server = spawn('node', ['.output/server/index.mjs'], {
  env: {
    ...process.env,
    // the rest of .env is passed on; mail is blanked so nothing is sent
    RESEND_API_KEY: '',
    PORT: String(port),
    DATABASE_URL: need('DATABASE_URL'),
    BETTER_AUTH_URL: `http://localhost:${port}`,
    BETTER_AUTH_SECRET: 'prove-only-secret-not-for-production-use',
    FACTCHECK_WORKER: 'off',
    R2_ENDPOINT: settings.endpoint,
    R2_BUCKET: settings.bucket,
    R2_ACCESS_KEY_ID: settings.accessKeyId,
    R2_SECRET_ACCESS_KEY: settings.secretAccessKey,
  },
  stdio: 'ignore',
})

let ok = false
try {
  await storage.put(key, { bytes: PNG, contentType: 'image/png' })
  await db`update entries set logo_key = ${key}, logo_hidden = false where id = ${id}`
  const url = `http://localhost:${port}/api/logo/${id}`
  let res: Response | null = null
  for (let i = 0; i < 60 && !res?.ok; i++) {
    res = await fetch(url).catch(() => null)
    if (!res?.ok) await new Promise((r) => setTimeout(r, 500))
  }
  const body = res ? Buffer.from(await res.arrayBuffer()) : null
  ok =
    !!res &&
    res.status === 200 &&
    res.headers.get('content-type') === 'image/png' &&
    !!body &&
    body.equals(PNG)
  console.log(ok ? 'PASS: logo served from the production bucket' : `FAIL: status ${res?.status}`)
} finally {
  server.kill()
  await storage.remove(key)
  await db`update entries set logo_key = null where id = ${id}`
  await db.end()
  const left = await storage.get(key)
  console.log(
    left === null ? 'PASS: logo deleted from the bucket' : 'FAIL: logo still in the bucket',
  )
  if (!ok || left !== null) process.exitCode = 1
}
