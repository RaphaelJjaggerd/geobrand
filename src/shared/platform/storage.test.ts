import { mkdtempSync } from 'node:fs'
import { utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { diskStorage, r2Settings, storage } from './storage'

const store = diskStorage(mkdtempSync(path.join(tmpdir(), 'geobrand-storage-')))

describe('disk storage', () => {
  it('keeps a file and gives it back with its type', async () => {
    await store.put('a.png', { bytes: Uint8Array.from([1, 2]), contentType: 'image/png' })

    expect(await store.get('a.png')).toEqual({
      bytes: Uint8Array.from([1, 2]),
      contentType: 'image/png',
    })
  })

  it('has nothing for a missing key, and forgets a removed one', async () => {
    expect(await store.get('none.png')).toBeNull()
    await store.put('b.webp', { bytes: Uint8Array.from([3]), contentType: 'image/webp' })
    await store.remove('b.webp')
    expect(await store.get('b.webp')).toBeNull()
  })

  it('names the newest file under a prefix, and nothing when no file has it', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geobrand-newest-'))
    const folder = diskStorage(dir)
    const file = { bytes: Uint8Array.from([1]), contentType: 'application/gzip' }
    expect(await folder.newest('backup-')).toBeNull()
    await folder.put('backup-old.gz', file)
    await folder.put('backup-new.gz', file)
    await folder.put('other.gz', file)
    await utimes(path.join(dir, 'backup-old.gz'), new Date('2026-01-01'), new Date('2026-01-01'))
    await utimes(path.join(dir, 'backup-new.gz'), new Date('2026-01-02'), new Date('2026-01-02'))
    await utimes(path.join(dir, 'other.gz'), new Date('2026-01-03'), new Date('2026-01-03'))

    expect(await folder.newest('backup-')).toEqual({
      key: 'backup-new.gz',
      modifiedAt: new Date('2026-01-02'),
    })
    expect(await folder.newest('nothing-')).toBeNull()
    expect(await diskStorage(path.join(dir, 'missing')).newest('backup-')).toBeNull()
  })

  it('refuses a key that leaves the folder', async () => {
    for (const key of ['../x.png', 'a/b.png', '..\\x.png', '/etc/passwd', '..'])
      await expect(store.get(key)).rejects.toThrow('Bad storage key')
  })
})

describe('which storage is used', () => {
  const names = ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] as const
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]))
  afterEach(() => {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name]
      else process.env[name] = saved[name]
    }
  })

  it('is the disk without the R2 settings, and when one is empty', () => {
    for (const name of names) delete process.env[name]
    expect(r2Settings()).toBeNull()
    for (const name of names) process.env[name] = 'x'
    process.env.R2_BUCKET = ''
    expect(r2Settings()).toBeNull()
    expect('createBucket' in storage()).toBe(false)
  })

  it('is R2 with all four', () => {
    for (const name of names) process.env[name] = 'x'
    process.env.R2_ENDPOINT = 'http://r2.test'
    expect(r2Settings()).toEqual({
      endpoint: 'http://r2.test',
      bucket: 'x',
      accessKeyId: 'x',
      secretAccessKey: 'x',
    })
    expect('createBucket' in storage()).toBe(true)
  })
})
