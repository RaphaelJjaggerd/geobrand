// File storage (PRD §2 D22, §3.13). Locally files go to a folder on disk (`UPLOAD_DIR`,
// default `.data/uploads`). With the four R2 settings set, `storage()` is an S3-compatible bucket
// (Cloudflare R2 in production, a local stand-in in development) behind the same `Storage` type.
import { createHash, createHmac } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { secret } from './secrets.ts'

export type Stored = { bytes: Uint8Array; contentType: string }
export type Storage = {
  put: (key: string, file: Stored) => Promise<void>
  /** The file under this key, or null when there is none. */
  get: (key: string) => Promise<Stored | null>
  remove: (key: string) => Promise<void>
  /** The most recently changed file whose key starts with `prefix`, or null when there is none. */
  newest: (prefix: string) => Promise<Listed | null>
}
export type Listed = { key: string; modifiedAt: Date }

// a key is `<name>.<ext>` with no folders, so a key can never leave the storage folder
const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
}

const checked = (key: string) => {
  if (!SAFE_KEY.test(key) || key.includes('..')) throw new Error('Bad storage key')
  return key
}

/** Local disk. The content type is kept in the file's extension. */
export const diskStorage = (dir: string): Storage => {
  const file = (key: string) => path.join(dir, checked(key))
  return {
    async put(key, { bytes }) {
      await mkdir(dir, { recursive: true })
      await writeFile(file(key), bytes)
    },
    async get(key) {
      const ext = path.extname(checked(key)).slice(1)
      const contentType = TYPES[ext]
      if (!contentType) return null
      try {
        return { bytes: new Uint8Array(await readFile(file(key))), contentType }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    },
    async remove(key) {
      await rm(file(key), { force: true })
    },
    async newest(prefix) {
      let names: string[]
      try {
        names = await readdir(dir)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
      let found: Listed | null = null
      for (const key of names.filter((name) => name.startsWith(prefix))) {
        const info = await stat(path.join(dir, key))
        if (info.isFile() && (!found || info.mtime > found.modifiedAt))
          found = { key, modifiedAt: info.mtime }
      }
      return found
    },
  }
}

/** The extension that keeps a content type, for building a key. */
export const extensionOf = (contentType: string) =>
  Object.entries(TYPES).find(([, type]) => type === contentType)?.[0] ?? null

export type R2Settings = {
  /** The S3 API address, e.g. `https://<account>.r2.cloudflarestorage.com`. */
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()
// RFC 3986 encoding, as AWS Signature Version 4 asks for in a path
const encode = (part: string) =>
  encodeURIComponent(part).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )

const unescapeXml = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** How long a call to the bucket may take, the body included, before it fails. */
const R2_TIMEOUT_MS = 5000

/**
 * An S3-compatible bucket, called with path-style addresses and Signature Version 4 (region
 * `auto`, which R2 accepts). A missing object reads as null; any other failure throws.
 */
export const r2Storage = (
  settings: R2Settings,
  timeoutMs = R2_TIMEOUT_MS,
): Storage & { createBucket: () => Promise<void> } => {
  const base = new URL(settings.endpoint)
  // a null key is the bucket itself
  // `query` is the sorted, already encoded query string of a bucket listing
  const call = async (
    method: 'PUT' | 'GET' | 'DELETE',
    key: string | null,
    body?: Stored,
    query = '',
  ) => {
    const bucketPath = `${base.pathname.replace(/\/$/, '')}/${encode(settings.bucket)}`
    const pathname = key === null ? bucketPath : `${bucketPath}/${encode(checked(key))}`
    const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')
    const day = stamp.slice(0, 8)
    const payloadHash = sha256(body?.bytes ?? '')
    const headers: Record<string, string> = {
      host: base.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': stamp,
    }
    if (body) headers['content-type'] = body.contentType
    const names = Object.keys(headers).sort()
    const canonical = [
      method,
      pathname,
      query,
      ...names.map((name) => `${name}:${headers[name]}`),
      '',
      names.join(';'),
      payloadHash,
    ].join('\n')
    const scope = `${day}/auto/s3/aws4_request`
    const toSign = ['AWS4-HMAC-SHA256', stamp, scope, sha256(canonical)].join('\n')
    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${settings.secretAccessKey}`, day), 'auto'), 's3'),
      'aws4_request',
    )
    const signature = createHmac('sha256', signingKey).update(toSign).digest('hex')
    // fetch sets the host header itself
    const sent = { ...headers }
    delete sent.host
    return fetch(`${base.origin}${pathname}${query && `?${query}`}`, {
      method,
      headers: {
        ...sent,
        authorization: `AWS4-HMAC-SHA256 Credential=${settings.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
      },
      body: body ? Buffer.from(body.bytes) : undefined,
      // a bucket that does not answer fails the call, so a request never waits on it for ever
      signal: AbortSignal.timeout(timeoutMs),
    })
  }
  const failed = async (what: string, response: Response) =>
    new Error(`R2 ${what} failed: ${response.status} ${(await response.text()).slice(0, 200)}`)
  return {
    async createBucket() {
      const response = await call('PUT', null)
      // 409: the bucket is already there and ours
      if (!response.ok && response.status !== 409) throw await failed('create bucket', response)
    },
    async put(key, file) {
      const response = await call('PUT', key, file)
      if (!response.ok) throw await failed('put', response)
    },
    async get(key) {
      const response = await call('GET', key)
      if (response.status === 404) return null
      if (!response.ok) throw await failed('get', response)
      return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        contentType: response.headers.get('content-type') ?? 'application/octet-stream',
      }
    },
    async remove(key) {
      const response = await call('DELETE', key)
      if (!response.ok && response.status !== 404) throw await failed('remove', response)
    },
    async newest(prefix) {
      let found: Listed | null = null
      let token: string | null = null
      do {
        // ListObjectsV2, 1,000 keys a page; parameters in name order, as Signature V4 asks
        const query: string = [
          ...(token ? [`continuation-token=${encode(unescapeXml(token))}`] : []),
          'list-type=2',
          `prefix=${encode(prefix)}`,
        ].join('&')
        const response = await call('GET', null, undefined, query)
        if (!response.ok) throw await failed('list', response)
        const page = await response.text()
        for (const [, body] of page.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const key = /<Key>([\s\S]*?)<\/Key>/.exec(body!)?.[1]
          const stamp = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(body!)?.[1]
          const modifiedAt = new Date(stamp ?? NaN)
          if (key === undefined || Number.isNaN(modifiedAt.getTime()))
            throw new Error('R2 list gave an object with no key or time')
          if (!found || modifiedAt > found.modifiedAt) found = { key: unescapeXml(key), modifiedAt }
        }
        token = /<IsTruncated>true<\/IsTruncated>/.test(page)
          ? (/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(page)?.[1] ?? null)
          : null
      } while (token)
      return found
    },
  }
}

/** The R2 settings from the environment: all four, or null (then files go to disk). */
export const r2Settings = (): R2Settings | null => {
  const endpoint = secret('R2_ENDPOINT')
  const bucket = secret('R2_BUCKET')
  const accessKeyId = secret('R2_ACCESS_KEY_ID')
  const secretAccessKey = secret('R2_SECRET_ACCESS_KEY')
  return endpoint && bucket && accessKeyId && secretAccessKey
    ? { endpoint, bucket, accessKeyId, secretAccessKey }
    : null
}

export const storage = (): Storage => {
  const r2 = r2Settings()
  return r2 ? r2Storage(r2) : diskStorage(process.env.UPLOAD_DIR ?? '.data/uploads')
}
