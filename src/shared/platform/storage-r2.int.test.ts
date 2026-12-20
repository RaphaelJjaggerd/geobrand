// The R2 storage against the local S3-compatible store of docker-compose.yml (profile `r2`):
// `docker compose --profile r2 up -d --wait`. It fails, and says so, when the store is not up.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { standInSettings } from './r2-stand-in'
import { r2Storage } from './storage'

// the address, bucket and keys come from r2-stand-in.env, which docker-compose.yml reads too
const settings = standInSettings('geobrand-storage-test')
const store = r2Storage(settings)

beforeAll(async () => {
  try {
    await store.createBucket()
  } catch (error) {
    throw new Error(
      `The local R2 stand-in is not running: docker compose --profile r2 up -d --wait (${(error as Error).message})`,
      { cause: error },
    )
  }
})

describe('R2 storage', () => {
  it('keeps a file and gives it back with its type', async () => {
    await store.put('r2-a.png', { bytes: Uint8Array.from([1, 2, 3]), contentType: 'image/png' })

    expect(await store.get('r2-a.png')).toEqual({
      bytes: Uint8Array.from([1, 2, 3]),
      contentType: 'image/png',
    })
  })

  it('has nothing for a missing key, and forgets a removed one', async () => {
    expect(await store.get('r2-none.png')).toBeNull()
    await store.put('r2-b.webp', { bytes: Uint8Array.from([9]), contentType: 'image/webp' })
    await store.remove('r2-b.webp')
    expect(await store.get('r2-b.webp')).toBeNull()
    await expect(store.remove('r2-b.webp')).resolves.toBeUndefined()
  })

  it('replaces a file put again under the same key', async () => {
    await store.put('r2-c.jpg', { bytes: Uint8Array.from([1]), contentType: 'image/jpeg' })
    await store.put('r2-c.jpg', { bytes: Uint8Array.from([2, 2]), contentType: 'image/jpeg' })
    expect((await store.get('r2-c.jpg'))?.bytes).toEqual(Uint8Array.from([2, 2]))
  })

  it('names the newest object under a prefix, and nothing for a prefix no key has', async () => {
    const file = { bytes: Uint8Array.from([1]), contentType: 'application/gzip' }
    await store.put('newest-a.gz', file)
    // the store stamps whole seconds
    await new Promise((done) => setTimeout(done, 1100))
    await store.put('newest-b.gz', file)
    await store.put('zzz-later-but-other-prefix.gz', file)

    expect((await store.newest('newest-'))?.key).toBe('newest-b.gz')
    expect(await store.newest('no-such-prefix-')).toBeNull()
  })

  it('refuses a key that leaves the bucket', async () => {
    await expect(store.get('../x.png')).rejects.toThrow('Bad storage key')
  })

  it('throws when the keys are wrong, rather than reading it as a missing file', async () => {
    const wrong = r2Storage({ ...settings, secretAccessKey: 'not-the-secret' })
    await expect(wrong.get('r2-a.png')).rejects.toThrow('R2 get failed: 403')
  })

  it('gives the compose file the port the stand-in settings point at', () => {
    const port = new URL(settings.endpoint).port
    const compose = readFileSync('docker-compose.yml', 'utf8')

    expect(compose).toContain(`'127.0.0.1:${port}:9000'`)
    expect(compose).toContain('env_file: r2-stand-in.env')
  })

  it('pins the stand-in image to a version', () => {
    expect(readFileSync('docker-compose.yml', 'utf8')).toMatch(/image: rustfs\/rustfs:\d/)
  })
})

describe('a bucket that never answers', () => {
  // accepts the connection and says nothing
  const silent = createServer(() => {})
  let silentSettings = settings
  beforeAll(async () => {
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done))
    silentSettings = {
      ...settings,
      endpoint: `http://127.0.0.1:${(silent.address() as AddressInfo).port}`,
    }
  })
  afterAll(() => {
    silent.closeAllConnections()
    silent.close()
  })

  it('fails a get within the timeout', async () => {
    const started = Date.now()

    await expect(r2Storage(silentSettings, 300).get('r2-a.png')).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(3000)
  })
})
