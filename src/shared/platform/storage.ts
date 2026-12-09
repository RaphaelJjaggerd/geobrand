// File storage (PRD §2 D22, §3.13). Locally files go to a folder on disk (`UPLOAD_DIR`,
// default `.data/uploads`). 8.3 adds the R2 side behind the same `Storage` type.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export type Stored = { bytes: Uint8Array; contentType: string }
export type Storage = {
  put: (key: string, file: Stored) => Promise<void>
  /** The file under this key, or null when there is none. */
  get: (key: string) => Promise<Stored | null>
  remove: (key: string) => Promise<void>
}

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
  }
}

/** The extension that keeps a content type, for building a key. */
export const extensionOf = (contentType: string) =>
  Object.entries(TYPES).find(([, type]) => type === contentType)?.[0] ?? null

export const storage = (): Storage => diskStorage(process.env.UPLOAD_DIR ?? '.data/uploads')
