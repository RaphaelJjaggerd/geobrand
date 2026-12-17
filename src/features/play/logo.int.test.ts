// Logos (PRD §3.5, D24). logo.dev is a stub: no test reaches the network.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { createDb } from '~/shared/db/client'
import { user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import { loadGeo } from '~/shared/geo/engine/load-file'
import { diskStorage, r2Storage } from '~/shared/platform/storage'

import { serveLogo, type LogoFetch } from './logo.server'
import { nextEntry, startRound } from './plays.server'
import { categories, entries, rounds, settings } from './schema'

const db = createDb(databaseUrl())
const map = loadGeo()
const start = new Date('2026-03-10T12:00:00Z')
const today = '2026-03-10'
const folder = mkdtempSync(path.join(tmpdir(), 'geobrand-logos-'))
const store = diskStorage(folder)
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 9, 9, 9])

// logo.dev's answer for a domain: a logo, or 404
const logoDev = vi.fn<LogoFetch>(async (url) =>
  url.includes('known.example')
    ? new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } })
    : url.includes('error.example')
      ? // a 404 that still says image/png: only the status check can refuse it
        new Response(new Uint8Array([1, 2, 3]), {
          status: 404,
          headers: { 'content-type': 'image/png' },
        })
      : url.includes('svg.example')
        ? new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })
        : new Response(null, { status: 404 }),
)
const deps = (token?: string | null) => ({
  storage: store,
  fetch: logoDev,
  token: token === null ? undefined : (token ?? 'tok'),
})

// 0: upload and a domain, 1: domain only, 2: unknown domain, 3: athlete with a domain, 4: nothing
let ids: number[]

const clean = async () => {
  await db.execute(
    sql`truncate entry_stats, guesses, factchecks, reports, plays, rounds, entries, categories, settings restart identity`,
  )
  await db.execute(sql`delete from "user"`)
}

beforeEach(async () => {
  await clean()
  logoDev.mockClear()
  for (const file of readdirSync(folder)) rmSync(path.join(folder, file))
  await db.insert(user).values([
    { id: 'ann', name: 'ann', email: 'ann@guest.invalid' },
    { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' },
  ])
  await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
  await db.insert(categories).values({ name: 'Cars', slug: 'cars', sortOrder: 0 })
  const base = {
    city: 'Nairobi',
    lat: -1.28,
    lon: 36.81,
    country: 'Kenya',
    region: 'Nairobi',
    label: 'Cars',
    category: 'cars',
    tier: 1 as const,
    year: 1990,
  }
  const made = await db
    .insert(entries)
    .values([
      { ...base, name: 'A', initials: 'A', kind: 'brand', domain: 'known.example' },
      { ...base, name: 'B', initials: 'B', kind: 'brand', domain: 'known.example' },
      { ...base, name: 'C', initials: 'C', kind: 'brand', domain: 'nothere.example' },
      { ...base, name: 'D', initials: 'D', kind: 'athlete', domain: 'known.example' },
      { ...base, name: 'E', initials: 'E', kind: 'brand' },
    ])
    .returning()
  ids = made.map((e) => e.id)
  await store.put('upload-a.png', { bytes: png, contentType: 'image/png' })
  await db.update(entries).set({ logoKey: 'upload-a.png' }).where(eq(entries.id, ids[0]!))
  await db.insert(rounds).values({ date: today, number: 10, entryIds: ids, source: 'auto' })
})

afterAll(async () => {
  await clean()
  await db.$client.end()
})

describe('serveLogo', () => {
  it('serves an upload before logo.dev', async () => {
    const logo = await serveLogo(db, deps(), ids[0]!)

    expect(logo).toEqual({ status: 200, bytes: png, contentType: 'image/png' })
    expect(logoDev).not.toHaveBeenCalled()
  })

  it('serves the logo.dev image for a brand with a domain, and writes nothing to disk', async () => {
    const before = readdirSync(folder)
    const logo = await serveLogo(db, deps(), ids[1]!)

    expect(logo).toMatchObject({ status: 200, contentType: 'image/png' })
    expect(logoDev.mock.calls[0]![0]).toContain('fallback=404')
    expect(readdirSync(folder)).toEqual(before)
  })

  it('is 404 for an unknown domain, an athlete, a brand with neither, and a missing entry', async () => {
    for (const id of [ids[2]!, ids[3]!, ids[4]!, 9999])
      expect(await serveLogo(db, deps(), id)).toEqual({ status: 404 })
  })

  it('never calls logo.dev without a token, but still serves uploads', async () => {
    expect(await serveLogo(db, deps(null), ids[1]!)).toEqual({ status: 404 })
    expect(await serveLogo(db, deps(null), ids[0]!)).toMatchObject({ status: 200 })
    expect(logoDev).not.toHaveBeenCalled()
  })

  it('is 404 when logo.dev fails', async () => {
    logoDev.mockRejectedValueOnce(new Error('network'))

    expect(await serveLogo(db, deps(), ids[1]!)).toEqual({ status: 404 })
  })

  it('is 404 for an error status that still says image/png, and for an SVG', async () => {
    for (const domain of ['error.example', 'svg.example']) {
      await db.update(entries).set({ domain }).where(eq(entries.id, ids[1]!))

      expect(await serveLogo(db, deps(), ids[1]!)).toEqual({ status: 404 })
    }
  })

  it('answers 404, not a hang or a throw, when the bucket never answers', async () => {
    const silent = createServer(() => {})
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const bucket = r2Storage(
        {
          endpoint: `http://127.0.0.1:${(silent.address() as AddressInfo).port}`,
          bucket: 'b',
          accessKeyId: 'k',
          secretAccessKey: 's',
        },
        300,
      )
      const started = Date.now()

      // entry 0 has an upload: its bytes are in the bucket that does not answer, and it has
      // a domain, which logo.dev (the stub) knows, so the logo still shows
      expect(await serveLogo(db, { ...deps(), storage: bucket }, ids[0]!)).toMatchObject({
        status: 200,
        contentType: 'image/png',
      })
      expect(Date.now() - started).toBeLessThan(3000)
      expect(await serveLogo(db, { ...deps(null), storage: bucket }, ids[0]!)).toEqual({
        status: 404,
      })
      // both reads failed, and each left a line in the server log
      expect(logged.mock.calls.map(([line]) => line)).toEqual([
        `logo: storage read failed for entry ${ids[0]}`,
        `logo: storage read failed for entry ${ids[0]}`,
      ])
    } finally {
      logged.mockRestore()
      silent.closeAllConnections()
      silent.close()
    }
  })

  it('gives the logo.dev call a timeout signal', async () => {
    await serveLogo(db, deps(), ids[1]!)

    expect(logoDev.mock.calls[0]![1]).toBeInstanceOf(AbortSignal)
  })
})

describe('the logo on the play card', () => {
  const as = { userId: 'ann', now: start, map, ipCountry: null }
  const logoOf = async (idx: number, logoDevOn: boolean) => {
    const { playId } = await startRound(db, as, { mode: 'daily', date: today })
    for (let i = 0; i < idx; i++) await nextEntry(db, as, { playId })
    return nextEntry(db, { ...as, logoDev: logoDevOn }, { playId })
  }

  it('is an address on our server, and never holds the domain', async () => {
    const entry = await logoOf(0, true)

    expect(entry!.logo).toBe(`/api/logo/${ids[0]}`)
    expect(JSON.stringify(entry)).not.toContain('example')
  })

  it('is none for a domain-only brand without a logo.dev token', async () => {
    const { playId } = await startRound(db, as, { mode: 'daily', date: today })
    expect((await nextEntry(db, as, { playId }))!.logo).toBe(`/api/logo/${ids[0]}`)
    // the first entry stays open until guessed; asking again returns it
    await db.execute(sql`update guesses set guessed_at = now(), points = 0`)
    expect((await nextEntry(db, as, { playId }))!.logo).toBeNull()
  })

  it('is none with the flag off', async () => {
    await db.update(settings).set({ json: { round1Date: '2026-03-01', flags: { logos: false } } })

    expect((await logoOf(0, true))!.logo).toBeNull()
    expect(await serveLogo(db, deps(), ids[0]!)).toEqual({ status: 404 })
  })

  it('is none once the logo is hidden', async () => {
    await db.update(entries).set({ logoHidden: true }).where(eq(entries.id, ids[0]!))

    expect((await logoOf(0, true))!.logo).toBeNull()
    expect(await serveLogo(db, deps(), ids[0]!)).toEqual({ status: 404 })
  })
})
