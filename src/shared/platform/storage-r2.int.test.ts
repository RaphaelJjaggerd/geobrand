// The R2 storage against the local S3-compatible store of docker-compose.yml (profile `r2`):
// `docker compose --profile r2 up -d --wait`. It fails, and says so, when the store is not up.
import { beforeAll, describe, expect, it } from 'vitest'

import { r2Storage, type R2Settings } from './storage'

const settings: R2Settings = {
  endpoint: process.env.R2_TEST_ENDPOINT ?? 'http://127.0.0.1:9100',
  bucket: 'geobrand-storage-test',
  accessKeyId: 'localkey',
  secretAccessKey: 'localsecret123',
}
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

  it('refuses a key that leaves the bucket', async () => {
    await expect(store.get('../x.png')).rejects.toThrow('Bad storage key')
  })

  it('throws when the keys are wrong, rather than reading it as a missing file', async () => {
    const wrong = r2Storage({ ...settings, secretAccessKey: 'not-the-secret' })
    await expect(wrong.get('r2-a.png')).rejects.toThrow('R2 get failed: 403')
  })
})
