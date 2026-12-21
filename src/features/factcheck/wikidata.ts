// The Wikidata client: the two requests of the check, a database cache with a
// maximum age, a timeout and retries (fixes F3, F4 and F6 of the vet).
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { wikidataCache } from './schema.ts'
import { parseFacts, type Item } from './compare.ts'

export type Db = PostgresJsDatabase<Record<string, unknown>>

/** An answer older than this is asked again, so a yearly recheck gets fresh facts. */
export const CACHE_MAX_AGE_DAYS = 30

export type WikidataOptions = {
  fetch?: typeof fetch
  /** Contact for the User-Agent, which Wikidata asks for. None is sent when unset. */
  contact?: string
  now?: () => Date
  waitMs?: number
  retryMs?: number
}

export function wikidata(db: Db, options: WikidataOptions = {}) {
  const doFetch = options.fetch ?? fetch
  const now = options.now ?? (() => new Date())
  const waitMs = options.waitMs ?? 400
  const retryMs = options.retryMs ?? 2000
  const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : undefined)
  const agent = options.contact
    ? `GeobrandFactCheck/1.0 (game data check; contact: ${options.contact})`
    : undefined

  async function getJson(url: string): Promise<unknown> {
    const [hit] = await db.select().from(wikidataCache).where(eq(wikidataCache.url, url))
    if (hit && now().getTime() - hit.fetchedAt.getTime() < CACHE_MAX_AGE_DAYS * 864e5)
      return hit.body
    let last = 'no answer'
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await doFetch(url, {
          headers: {
            ...(agent ? { 'User-Agent': agent } : {}),
            Accept: 'application/sparql-results+json, application/json',
          },
          signal: AbortSignal.timeout(30_000),
        })
        if (res.status === 429 || res.status >= 500) last = `${res.status} ${url}`
        else if (!res.ok) throw new Error(`${res.status} ${url}`)
        else {
          const body = (await res.json()) as { error?: unknown }
          // the action API reports errors as a 200 with an `error` field: never cached (F3)
          if (body && typeof body === 'object' && 'error' in body) last = `error answer ${url}`
          else {
            await db
              .insert(wikidataCache)
              .values({ url, body, fetchedAt: now() })
              .onConflictDoUpdate({ target: wikidataCache.url, set: { body, fetchedAt: now() } })
            await sleep(waitMs)
            return body
          }
        }
      } catch (error) {
        // a refusal is final; a network error or timeout is tried again (F4)
        if (error instanceof Error && /^\d{3} /.test(error.message)) throw error
        last = error instanceof Error ? error.message : String(error)
      }
      if (attempt < 3) await sleep(retryMs * (attempt + 1))
    }
    throw new Error(`gave up on ${url}: ${last}`)
  }

  async function candidates(name: string) {
    const url =
      'https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=6&search=' +
      encodeURIComponent(name)
    const body = (await getJson(url)) as { search?: Array<{ id: string }> }
    return (body.search ?? []).map((s) => s.id)
  }

  /** One query for the facts we compare, for each candidate. */
  async function facts(ids: string[], person: boolean): Promise<Record<string, Item>> {
    const props = person ? ['P19'] : ['P159', 'P740']
    const date = person ? 'P569' : 'P571'
    const q = `SELECT ?item ?itemLabel ?prop ?place ?placeLabel ?coord ?iso ?date ?human ?site WHERE {
    VALUES ?item { ${ids.map((i) => 'wd:' + i).join(' ')} }
    BIND(EXISTS { ?item wdt:P31 wd:Q5 } AS ?human)
    OPTIONAL { ?item wdt:${date} ?date }
    OPTIONAL { ?item wdt:P856 ?site }
    OPTIONAL {
      VALUES ?prop { ${props.map((p) => 'wdt:' + p).join(' ')} }
      ?item ?prop ?place .
      OPTIONAL { ?place wdt:P625 ?coord }
      OPTIONAL { ?place wdt:P17 ?pc . ?pc wdt:P297 ?iso }
    }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  }`
    const body = (await getJson(
      'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q),
    )) as { results: { bindings: Array<Record<string, { value: string } | undefined>> } }
    return parseFacts(body.results.bindings)
  }

  /** The English Wikipedia summary of a Wikidata item: its extract and page, or null when it has none. */
  async function summary(id: string): Promise<{ extract: string; page: string } | null> {
    const links = (await getJson(
      'https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks&sitefilter=enwiki&ids=' +
        encodeURIComponent(id),
    )) as { entities?: Record<string, { sitelinks?: { enwiki?: { title: string } } }> }
    const title = links.entities?.[id]?.sitelinks?.enwiki?.title
    if (!title) return null
    const page = (await getJson(
      'https://en.wikipedia.org/api/rest_v1/page/summary/' +
        encodeURIComponent(title.replaceAll(' ', '_')),
    )) as { type?: string; extract?: string; content_urls?: { desktop?: { page?: string } } }
    // a disambiguation page says nothing about the entry
    if (!page.extract || page.type === 'disambiguation') return null
    return {
      extract: page.extract,
      page:
        page.content_urls?.desktop?.page ??
        'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replaceAll(' ', '_')),
    }
  }

  return { candidates, facts, summary }
}
