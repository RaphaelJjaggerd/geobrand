import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { adminActions, type AdminCaller } from './admin.server'
import { createDb } from '~/shared/db/client'
import { auditLog, categories, entries, factchecks, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import { factFrom, fillFacts } from '~/features/factcheck'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }
const quick = { waitMs: 0, retryMs: 0 }

const entry = (name: string, extra: Partial<typeof entries.$inferInsert> = {}) => ({
  name,
  initials: name.slice(0, 2),
  kind: 'brand' as const,
  label: 'Phones',
  category: 'food',
  tier: 1 as const,
  year: 1997,
  city: 'Nairobi',
  lat: -1.28333,
  lon: 36.81667,
  country: 'Kenya',
  region: 'Nairobi',
  checkedAt: '2026-01-01',
  ...extra,
})

// Wikipedia pages by Wikidata id: Q1 and Q2 have an article, Q3 a disambiguation page, Q4 none
const pages: Record<string, { title: string; body: object } | undefined> = {
  Q1: {
    title: 'Safaricom',
    body: {
      type: 'standard',
      extract: 'Safaricom is a Kenyan telecom. It was founded in 1997. It has many customers.',
      content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Safaricom' } },
    },
  },
  Q2: { title: 'Glock', body: { type: 'standard', extract: 'Glock is a firearm maker.' } },
  Q3: { title: 'Perrier', body: { type: 'disambiguation', extract: 'Perrier may refer to:' } },
}

/** Answers the two Wikipedia requests: the sitelink of an item, then the summary of its page. */
function fakeWikipedia(calls: string[] = []) {
  return (async (input: string | URL | Request) => {
    const url = String(input)
    calls.push(url)
    const id = /ids=(Q\d+)/.exec(url)?.[1]
    if (id) {
      const page = pages[id]
      return Response.json({
        entities: { [id]: page ? { sitelinks: { enwiki: { title: page.title } } } : {} },
      })
    }
    const title = decodeURIComponent(url.split('/summary/')[1]!).replaceAll('_', ' ')
    const page = Object.values(pages).find((p) => p?.title === title)
    return page ? Response.json(page.body) : new Response('', { status: 404 })
  }) as typeof fetch
}

// 1 Safaricom (matched, no fact), 2 Glock (matched, admin wrote a fact), 3 Perrier (disambiguation),
// 4 Indomie (matched to an item with no article), 5 Adidas (no factcheck match), 6 Orange (mismatch)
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
      entry('Safaricom'),
      entry('Glock', { fact: 'Written by the admin.' }),
      entry('Perrier'),
      entry('Indomie'),
      entry('Adidas'),
      entry('Orange'),
    ])
  const at = new Date()
  await db.insert(factchecks).values([
    { entryId: 1, status: 'ok', item: 'Q1', findings: [], checkedAt: at },
    { entryId: 2, status: 'ok', item: 'Q2', findings: [], checkedAt: at },
    { entryId: 3, status: 'ok', item: 'Q3', findings: [], checkedAt: at },
    { entryId: 4, status: 'ok', item: 'Q4', findings: [], checkedAt: at },
    { entryId: 6, status: 'mismatch', item: 'Q1', findings: [], checkedAt: at },
  ])
})

const saved = async (id: number) => {
  const [row] = await db
    .select({ fact: entries.fact, source: entries.factSource })
    .from(entries)
    .where(eq(entries.id, id))
  return row!
}

describe('factFrom', () => {
  it('takes the first two sentences when they fit and one when they do not', () => {
    expect(factFrom('A is b. It is c. It is d.')).toBe('A is b. It is c.')
    const long = 'It is ' + 'long '.repeat(45) + 'ok.'
    expect(factFrom(`First. ${long}`)).toBe('First.')
    const cut = factFrom(long.repeat(2))!
    expect(cut.length).toBeLessThanOrEqual(200)
    expect(cut.endsWith('…')).toBe(true)
  })
})

describe('filling facts from Wikipedia', () => {
  it('fills a matched entry with the first sentences and its Wikipedia page', async () => {
    const summary = await fillFacts(db, { fetch: fakeWikipedia(), ...quick })
    expect(await saved(1)).toEqual({
      fact: 'Safaricom is a Kenyan telecom. It was founded in 1997.',
      source: 'https://en.wikipedia.org/wiki/Safaricom',
    })
    expect(summary).toEqual({ filled: 1, skipped: 2, errors: 0 })
  })

  it('writes one audit row for a run, naming who asked and what each entry got', async () => {
    await fillFacts(db, { fetch: fakeWikipedia(), adminId: 'owner', ...quick })
    // a run that fills nothing changes nothing, so it writes no row
    await fillFacts(db, { fetch: fakeWikipedia(), adminId: 'owner', ...quick })
    expect(await db.select().from(auditLog)).toMatchObject([
      {
        adminId: 'owner',
        action: 'entry.facts',
        target: 'entries (1 filled)',
        before: { facts: [{ id: 1, fact: null }] },
        after: {
          facts: [
            {
              id: 1,
              fact: 'Safaricom is a Kenyan telecom. It was founded in 1997.',
              source: 'https://en.wikipedia.org/wiki/Safaricom',
            },
          ],
        },
      },
    ])
  })

  it('never overwrites a fact the admin wrote, and does not even ask for it', async () => {
    const calls: string[] = []
    await fillFacts(db, { fetch: fakeWikipedia(calls), ...quick })
    expect(await saved(2)).toEqual({ fact: 'Written by the admin.', source: null })
    expect(calls.some((u) => u.includes('ids=Q2'))).toBe(false)
  })

  it('leaves alone a disambiguation page, an item with no article, and an unmatched or mismatched entry', async () => {
    await fillFacts(db, { fetch: fakeWikipedia(), ...quick })
    for (const id of [3, 4, 5, 6]) expect(await saved(id)).toEqual({ fact: null, source: null })
  })

  it('does not overwrite a fact written while it was fetching', async () => {
    const fetchThenWrite = (async (input: string | URL | Request) => {
      const res = await fakeWikipedia()(input)
      await db.update(entries).set({ fact: 'Typed meanwhile.' }).where(eq(entries.id, 1))
      return res
    }) as typeof fetch
    await fillFacts(db, { fetch: fetchThenWrite, ids: [1], ...quick })
    expect(await saved(1)).toEqual({ fact: 'Typed meanwhile.', source: null })
  })

  it('counts an entry whose request failed and goes on', async () => {
    const down = (async () => new Response('', { status: 404 })) as typeof fetch
    expect(await fillFacts(db, { fetch: down, ...quick })).toMatchObject({ filled: 0, errors: 3 })
  })
})

describe('saving a fact in the admin', () => {
  const form = (fact: string | undefined) => ({
    id: 1,
    name: 'Safaricom',
    kind: 'brand' as const,
    label: 'Phones',
    category: 'food',
    tier: 1 as const,
    year: 1997,
    city: 'Nairobi',
    lat: -1.28333,
    lon: 36.81667,
    country: 'Kenya',
    fact,
  })

  it('keeps the Wikipedia link when the fact is saved unchanged, and drops it when edited', async () => {
    await fillFacts(db, { fetch: fakeWikipedia(), ids: [1], ...quick })
    const fetched = await saved(1)
    await adminActions.saveEntry(db, owner, form(fetched.fact!))
    expect(await saved(1)).toEqual(fetched)
    await adminActions.saveEntry(db, owner, form('Edited by hand.'))
    expect(await saved(1)).toEqual({ fact: 'Edited by hand.', source: null })
  })

  it('clears a fact left empty, and refuses one over 200 characters', async () => {
    await adminActions.saveEntry(db, owner, form('Something.'))
    await adminActions.saveEntry(db, owner, form(undefined))
    expect(await saved(1)).toEqual({ fact: null, source: null })
    await expect(adminActions.saveEntry(db, owner, form('x'.repeat(201)))).rejects.toThrow()
  })

  const fill = (fetch = fakeWikipedia()) => fillFacts(db, { fetch, ids: [1], ...quick })

  it('a fact cleared on the entry form is not filled again, however often the entry is saved', async () => {
    await fill()
    await adminActions.saveEntry(db, owner, form(undefined))
    await adminActions.saveEntry(db, owner, form(undefined))
    expect(await fill()).toMatchObject({ filled: 0 })
    expect(await saved(1)).toEqual({ fact: null, source: null })
  })

  it('a fact cleared by an empty cell in a CSV import is not filled again', async () => {
    await fill()
    const csv = await adminActions.exportEntries(db, owner)
    const emptied = csv.replace('Safaricom is a Kenyan telecom. It was founded in 1997.', '')
    const report = await adminActions.importEntries(db, owner, { csv: emptied, save: true })
    expect(report.errors).toEqual([])
    await fill()
    expect(await saved(1)).toEqual({ fact: null, source: null })
  })

  it('still fills an entry that was saved but never had a fact', async () => {
    await adminActions.saveEntry(db, owner, form(undefined))
    expect(await fill()).toMatchObject({ filled: 1 })
  })

  it('keeps a fact written after a clear, and a later clear holds again', async () => {
    await fill()
    await adminActions.saveEntry(db, owner, form(undefined))
    await adminActions.saveEntry(db, owner, form('Written afterwards.'))
    await fill()
    expect(await saved(1)).toEqual({ fact: 'Written afterwards.', source: null })
    await adminActions.saveEntry(db, owner, form(undefined))
    await fill()
    expect(await saved(1)).toEqual({ fact: null, source: null })
  })

  it('does not fill a fact written and cleared while it was fetching', async () => {
    const fetchThenClear = (async (input: string | URL | Request) => {
      const res = await fakeWikipedia()(input)
      await adminActions.saveEntry(db, owner, form('Typed meanwhile.'))
      await adminActions.saveEntry(db, owner, form(undefined))
      return res
    }) as typeof fetch
    await fill(fetchThenClear)
    expect(await saved(1)).toEqual({ fact: null, source: null })
  })

  it('a fact edited in a CSV import loses the link too, and an export carries the column', async () => {
    await fillFacts(db, { fetch: fakeWikipedia(), ids: [1], ...quick })
    const csv = await adminActions.exportEntries(db, owner)
    expect(csv.split('\n')[0]).toMatch(/,notes,fact$/)
    const edited = csv.replace('Safaricom is a Kenyan telecom. It was founded in 1997.', 'Mine.')
    const report = await adminActions.importEntries(db, owner, { csv: edited, save: true })
    expect(report.errors).toEqual([])
    expect(await saved(1)).toEqual({ fact: 'Mine.', source: null })
  })
})
