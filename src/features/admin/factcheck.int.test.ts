import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { adminActions, type AdminCaller } from './admin.server'
import recorded from './factcheck.fixtures.json'
import { createDb } from '~/shared/db/client'
import { categories, entries, factchecks, user, wikidataCache } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { FACTCHECK_QUEUE, runFactcheck } from '~/features/factcheck'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const today = '2026-03-10'

const entry = (
  name: string,
  year: number,
  [city, country, region]: [string, string, string],
  [lat, lon]: [number, number],
  extra: Partial<typeof entries.$inferInsert> = {},
) => ({
  name,
  initials: name.slice(0, 2),
  kind: 'brand' as const,
  label: 'Phones',
  category: 'food',
  tier: 1 as const,
  year,
  city,
  lat,
  lon,
  country,
  region,
  checkedAt: '2026-01-01',
  ...extra,
})

const safaricom = () =>
  entry('Safaricom', 1997, ['Nairobi', 'Kenya', 'Nairobi'], [-1.28333, 36.81667])
const glock = () =>
  entry('Glock', 1963, ['Deutsch-Wagram', 'Austria', 'Lower Austria'], [48.29972, 16.56667], {
    domain: 'glock.example',
  })
const perrier = () => entry('Perrier', 1863, ['Vergèze', 'France', 'Gard'], [43.74404, 4.22109])
const indomie = () =>
  entry('Indomie', 1972, ['Jakarta', 'Indonesia', 'Jakarta'], [-6.21462, 106.84513])
const adidas = () =>
  entry('Adidas', 1949, ['Herzogenaurach', 'Germany', 'Bavaria'], [49.56798, 10.88565])

// Real Wikidata answers by request URL, copied from `wikidata_cache` after the first full
// run (2026-12-11). The one under an empty `search=` is a real error answer (a 200 with an
// `error` field), asked for by hand the same day.
const answers: Record<string, unknown> = recorded
const errorAnswer =
  answers[
    'https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=6&search='
  ]

/** Replays the recorded answers. A search for Adidas gets the error answer; anything else unrecorded is a 404. */
function fakeWikidata(calls: string[] = []) {
  return (async (input: string | URL | Request) => {
    const url = String(input)
    calls.push(url)
    const body = url.endsWith('&search=Adidas') ? errorAnswer : answers[url]
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 })
  }) as typeof fetch
}

const quick = { waitMs: 0, retryMs: 0 }

// entries: 1 Safaricom (matches, no domain), 2 Glock (Wikidata says Ferlach; domain set),
// 3 Perrier (no candidate matches), 4 Adidas (Wikidata answers with an error)
beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, factchecks, wikidata_cache, reports, entries, categories restart identity cascade`,
  )
  await db.delete(user)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'owner', email: 'o@example.com', role: 'admin' })
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
  await db.insert(entries).values([safaricom(), glock(), perrier(), adidas()])
})

describe('the factcheck', () => {
  it('puts a mismatch, a missing item and an error in the review queue, and a clean entry not', async () => {
    const summary = await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    expect(summary).toMatchObject({ checked: 3, mismatches: 2, errors: 1 })
    const queue = await adminActions.reviewQueue(db, owner)
    expect(queue.map((e) => e.name)).toEqual(['Glock', 'Perrier', 'Adidas'])
    expect(queue[0]!.factcheck).toMatch(
      /city: ours Deutsch-Wagram, Austria, Wikidata Ferlach \(P159, AT\) \(261 km off\)/,
    )
    expect(queue[1]!.factcheck).toMatch(/not found/)
    expect(queue[2]!.factcheck).toMatch(/^not checked/)
  })

  it('counts a clean entry as checked, and an entry that errored as not', async () => {
    await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    const checked = Object.fromEntries(
      (await db.select().from(entries)).map((e) => [e.name, e.checkedAt]),
    )
    expect(checked.Safaricom).toBe(today)
    expect(checked.Adidas).toBe('2026-01-01')
    const [errored] = await db.select().from(factchecks).where(eq(factchecks.entryId, 4))
    expect(errored!.status).toBe('error')
  })

  it('does not cache an answer that holds an error', async () => {
    await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    const urls = (await db.select().from(wikidataCache)).map((r) => r.url)
    expect(urls.some((u) => u.includes('search=Adidas'))).toBe(false)
    expect(urls.some((u) => u.includes('search=Safaricom'))).toBe(true)
  })

  it('does not ask Wikidata twice for a cached answer, and asks again when it is old', async () => {
    const calls: string[] = []
    const fetch = fakeWikidata(calls)
    const ids = [1, 2, 3] // not Adidas: an error is never cached, so it is always asked again
    await runFactcheck(db, { fetch, today, ids, ...quick })
    const first = calls.length
    expect(first).toBe(6)
    await runFactcheck(db, { fetch, today, ids, ...quick })
    expect(calls.length).toBe(first)
    const later = () => new Date(Date.now() + 31 * 864e5)
    await runFactcheck(db, { fetch, today, ids, now: later, ...quick })
    expect(calls.length).toBe(2 * first)
  })

  it('gives a brand with no domain the official website', async () => {
    const summary = await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    const domains = Object.fromEntries(
      (await db.select().from(entries)).map((e) => [e.name, e.domain]),
    )
    expect(domains).toMatchObject({ Safaricom: 'safaricom.co.ke', Perrier: null })
    expect(summary.domainsFilled).toBe(1)
  })

  it('leaves an owner-set domain alone on an item that matches', async () => {
    await db.update(entries).set({ domain: 'owner.example' }).where(eq(entries.id, 1))
    const summary = await runFactcheck(db, { fetch: fakeWikidata(), today, ids: [1], ...quick })
    expect(summary).toMatchObject({ mismatches: 0, domainsFilled: 0 })
    const [row] = await db.select().from(entries).where(eq(entries.id, 1))
    expect(row!.domain).toBe('owner.example')
  })

  it('does not fill a domain from an item that disagrees with the entry on place', async () => {
    await db.insert(entries).values(indomie())
    const summary = await runFactcheck(db, { fetch: fakeWikidata(), today, ids: [5], ...quick })
    expect(summary).toMatchObject({ mismatches: 1, domainsFilled: 0 })
    const [row] = await db.select().from(entries).where(eq(entries.id, 5))
    expect(row!.domain).toBeNull()
  })

  it('takes a mismatch out of the queue when the owner presses Fixed, and puts it back on a new mismatch', async () => {
    await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    await adminActions.fixEntry(db, owner, { id: 2 })
    expect((await adminActions.reviewQueue(db, owner)).map((e) => e.name)).toEqual([
      'Perrier',
      'Adidas',
    ])
    await db.delete(wikidataCache)
    await runFactcheck(db, { fetch: fakeWikidata(), today, ids: [2], ...quick })
    expect((await adminActions.reviewQueue(db, owner)).map((e) => e.name)).toEqual([
      'Glock',
      'Perrier',
      'Adidas',
    ])
  })

  it('keeps an earlier mismatch when a later run errors', async () => {
    await runFactcheck(db, { fetch: fakeWikidata(), today, ids: [2], ...quick })
    await db.delete(wikidataCache)
    const down = (async () => new Response('', { status: 404 })) as typeof fetch
    const summary = await runFactcheck(db, { fetch: down, today, ids: [2], ...quick })
    expect(summary.errors).toBe(1)
    const [check] = await db.select().from(factchecks).where(eq(factchecks.entryId, 2))
    expect(check!.status).toBe('mismatch')
  })

  it('queues a job for the worker when an admin asks, and refuses anyone else', async () => {
    await expect(adminActions.requestFactcheck(db, { ...owner, role: 'user' }, {})).rejects.toThrow(
      'Not allowed',
    )
    expect(await adminActions.requestFactcheck(db, owner, { ids: [1, 2] })).toEqual({
      queued: true,
    })
    // read from the job table: another test's worker may already have taken it
    const jobs = await db.execute<{ data: { ids: number[] } }>(
      sql`select data from pgboss.job where name = ${FACTCHECK_QUEUE} order by created_on desc limit 1`,
    )
    expect(jobs[0]?.data.ids).toEqual([1, 2])
  })
})
