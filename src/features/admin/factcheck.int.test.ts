import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { adminActions, type AdminCaller } from './admin.server'
import { createDb } from '~/shared/db/client'
import { categories, entries, factchecks, user, wikidataCache } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { FACTCHECK_QUEUE, runFactcheck } from '~/features/factcheck'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const today = '2026-03-10'

const entry = (name: string, extra: Partial<typeof entries.$inferInsert> = {}) => ({
  name,
  initials: name.slice(0, 2),
  kind: 'brand' as const,
  label: 'Phones',
  category: 'food',
  tier: 1 as const,
  year: 1997,
  city: 'Nairobi',
  lat: -1.29,
  lon: 36.82,
  country: 'Kenya',
  region: 'Nairobi',
  checkedAt: '2026-01-01',
  ...extra,
})

// Recorded shapes of the two Wikidata APIs. Search answers by name; the query answers by item.
const search: Record<string, string[]> = { Acme: ['Q1'], Bolt: ['Q2'], Dune: ['Q4'], Eve: ['Q5'] }
const v = (value: string) => ({ value })
const row = (item: string, extra: Record<string, { value: string }>) => ({
  item: v('http://www.wikidata.org/entity/' + item),
  human: v('false'),
  ...extra,
})
const hq = (name: string, lat: number, lon: number, iso: string) => ({
  prop: v('http://www.wikidata.org/prop/direct/P159'),
  place: v('http://www.wikidata.org/entity/Q999'),
  placeLabel: v(name),
  coord: v(`Point(${lon} ${lat})`),
  iso: v(iso),
})
const items: Record<string, unknown[]> = {
  // matches Acme; two rows (one per fact) the way SPARQL returns them
  Q1: [
    row('Q1', {
      ...hq('Nairobi', -1.29, 36.82, 'KE'),
      date: v('1997-01-01T00:00:00Z'),
      site: v('https://www.acme.example/en/'),
    }),
  ],
  // Bolt is headquartered in Berlin, and has a website that must not replace our domain
  Q2: [
    row('Q2', {
      ...hq('Berlin', 52.52, 13.4, 'DE'),
      date: v('1997-01-01T00:00:00Z'),
      site: v('https://other.example'),
    }),
  ],
  // Eve's namesake is in Berlin, with a website that must not become Eve's domain
  Q5: [
    row('Q5', {
      ...hq('Berlin', 52.52, 13.4, 'DE'),
      date: v('1997-01-01T00:00:00Z'),
      site: v('https://namesake.example'),
    }),
  ],
}

function fakeWikidata(calls: string[] = [], failFor = 'Dune') {
  return (async (input: string | URL | Request) => {
    const url = String(input)
    calls.push(url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (url.includes('wbsearchentities')) {
      const name = decodeURIComponent(url.split('search=')[1]!)
      if (name === failFor) return json({ error: { code: 'internal_api_error' } }) // a 200 with an error
      return json({ search: (search[name] ?? []).map((id) => ({ id })) })
    }
    const query = decodeURIComponent(url.split('query=')[1]!)
    const bindings = [...query.matchAll(/wd:(Q\d+)/g)].flatMap((m) => items[m[1]!] ?? [])
    return json({ results: { bindings } })
  }) as typeof fetch
}

const quick = { waitMs: 0, retryMs: 0 }

// entries: 1 Acme (matches, no domain), 2 Bolt (Berlin, domain set), 3 Cara (not on Wikidata),
// 4 Dune (Wikidata answers with an error)
beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, factchecks, wikidata_cache, reports, entries, categories restart identity cascade`,
  )
  await db.delete(user)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'owner', email: 'o@example.com', role: 'admin' })
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
  await db
    .insert(entries)
    .values([
      entry('Acme'),
      entry('Bolt', { domain: 'bolt.example' }),
      entry('Cara'),
      entry('Dune'),
    ])
})

describe('the factcheck', () => {
  it('puts a mismatch and a missing item in the review queue, and a clean entry not', async () => {
    const summary = await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    expect(summary).toMatchObject({ checked: 3, mismatches: 2, errors: 1 })
    const queue = await adminActions.reviewQueue(db, owner)
    expect(queue.map((e) => e.name)).toEqual(['Bolt', 'Cara'])
    expect(queue[0]!.factcheck).toMatch(/city: ours Nairobi, Kenya, Wikidata Berlin \(P159, DE\)/)
    expect(queue[1]!.factcheck).toMatch(/not found/)
  })

  it('counts a clean entry as checked, and an entry that errored as not', async () => {
    await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    const checked = Object.fromEntries(
      (await db.select().from(entries)).map((e) => [e.name, e.checkedAt]),
    )
    expect(checked.Acme).toBe(today)
    expect(checked.Dune).toBe('2026-01-01')
    const [dune] = await db.select().from(factchecks).where(eq(factchecks.entryId, 4))
    expect(dune!.status).toBe('error')
  })

  it('does not cache an answer that holds an error', async () => {
    await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    const urls = (await db.select().from(wikidataCache)).map((r) => r.url)
    expect(urls.some((u) => u.includes('search=Dune'))).toBe(false)
    expect(urls.some((u) => u.includes('search=Acme'))).toBe(true)
  })

  it('does not ask Wikidata twice for a cached answer, and asks again when it is old', async () => {
    const calls: string[] = []
    const fetch = fakeWikidata(calls, 'none')
    await runFactcheck(db, { fetch, today, ...quick })
    const first = calls.length
    expect(first).toBeGreaterThan(0)
    await runFactcheck(db, { fetch, today, ...quick })
    expect(calls.length).toBe(first)
    const later = () => new Date(Date.now() + 31 * 864e5)
    await runFactcheck(db, { fetch, today, now: later, ...quick })
    expect(calls.length).toBe(2 * first)
  })

  it('gives a brand with no domain the official website, and leaves an owner-set domain alone', async () => {
    const summary = await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    const domains = Object.fromEntries(
      (await db.select().from(entries)).map((e) => [e.name, e.domain]),
    )
    expect(domains).toMatchObject({ Acme: 'acme.example', Bolt: 'bolt.example', Cara: null })
    expect(summary.domainsFilled).toBe(1)
  })

  it('does not fill a domain from an item that disagrees with the entry on place', async () => {
    await db.insert(entries).values(entry('Eve'))
    const summary = await runFactcheck(db, { fetch: fakeWikidata(), today, ids: [5], ...quick })
    expect(summary).toMatchObject({ mismatches: 1, domainsFilled: 0 })
    const [eve] = await db.select().from(entries).where(eq(entries.id, 5))
    expect(eve!.domain).toBeNull()
  })

  it('takes a mismatch out of the queue when the owner presses Fixed, and puts it back on a new mismatch', async () => {
    await runFactcheck(db, { fetch: fakeWikidata(), today, ...quick })
    await adminActions.fixEntry(db, owner, { id: 2 })
    expect((await adminActions.reviewQueue(db, owner)).map((e) => e.name)).toEqual(['Cara'])
    await db.delete(wikidataCache)
    await runFactcheck(db, { fetch: fakeWikidata(), today, ids: [2], ...quick })
    expect((await adminActions.reviewQueue(db, owner)).map((e) => e.name)).toEqual(['Bolt', 'Cara'])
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
