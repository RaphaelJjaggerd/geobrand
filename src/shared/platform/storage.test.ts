import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { diskStorage } from './storage'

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

  it('refuses a key that leaves the folder', async () => {
    for (const key of ['../x.png', 'a/b.png', '..\\x.png', '/etc/passwd', '..'])
      await expect(store.get(key)).rejects.toThrow('Bad storage key')
  })
})
