// The factcheck (PRD §3.9, §3.10): each entry against Wikidata. A difference puts the
// entry in the review queue (a `mismatch` row in `factchecks`); an entry that errored
// is not counted as checked; a brand with no `domain` gets the official website of an item that matches it.
import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm'

import { entries, factchecks } from '../../shared/db/schema.ts'
import { compare, domainOf, pick } from './compare.ts'
import type { Finding } from './schema.ts'
import { wikidata, type Db, type WikidataOptions } from './wikidata.ts'

export type FactcheckSummary = {
  checked: number
  mismatches: number
  errors: number
  domainsFilled: number
}

/**
 * Checks the entries with these ids, or all of them. One entry's failure is recorded and
 * the run goes on. `today` is the UTC day written to `checkedAt` for a clean entry.
 */
export async function runFactcheck(
  db: Db,
  options: WikidataOptions & {
    ids?: number[]
    today?: string
    onProgress?: (n: number, of: number) => void
  } = {},
): Promise<FactcheckSummary> {
  const now = options.now ?? (() => new Date())
  const today = options.today ?? now().toISOString().slice(0, 10)
  const client = wikidata(db, options)
  const rows = await db
    .select()
    .from(entries)
    .where(options.ids ? inArray(entries.id, options.ids) : undefined)
    .orderBy(asc(entries.id))
  const summary: FactcheckSummary = { checked: 0, mismatches: 0, errors: 0, domainsFilled: 0 }

  for (const e of rows) {
    const person = e.kind === 'athlete'
    try {
      const ids = await client.candidates(e.name)
      const w = ids.length ? pick(await client.facts(ids, person), ids, person) : null
      const findings = compare(e, w)
      const status = findings.length ? 'mismatch' : 'ok'
      // only from an item that agrees with us: a mismatch may be another company of the same name
      const site =
        !person && !e.domain && status === 'ok'
          ? w?.websites.map(domainOf).find(Boolean)
          : undefined
      await db.transaction(async (tx) => {
        await tx
          .insert(factchecks)
          .values({ entryId: e.id, status, item: w?.id ?? null, findings, checkedAt: now() })
          .onConflictDoUpdate({
            target: factchecks.entryId,
            set: { status, item: w?.id ?? null, findings, checkedAt: now() },
          })
        if (status === 'ok')
          await tx.update(entries).set({ checkedAt: today }).where(eq(entries.id, e.id))
        if (site) {
          // never overwrites a domain the owner set, even one set since the entry was read
          const filled = await tx
            .update(entries)
            .set({ domain: site })
            .where(and(eq(entries.id, e.id), or(isNull(entries.domain), eq(entries.domain, ''))))
            .returning({ id: entries.id })
          summary.domainsFilled += filled.length
        }
      })
      summary.checked++
      if (status === 'mismatch') summary.mismatches++
    } catch (error) {
      summary.errors++
      const findings: Finding[] = [
        {
          check: 'error',
          ours: '',
          wikidata: error instanceof Error ? error.message : String(error),
        },
      ]
      // an earlier mismatch stays in the queue; the entry's `checkedAt` is not touched
      await db
        .insert(factchecks)
        .values({ entryId: e.id, status: 'error', item: null, findings, checkedAt: now() })
        .onConflictDoUpdate({
          target: factchecks.entryId,
          set: { status: 'error', item: null, findings, checkedAt: now() },
          setWhere: ne(factchecks.status, 'mismatch'),
        })
    }
    options.onProgress?.(summary.checked + summary.errors, rows.length)
  }
  return summary
}

/** The queue's one-line account of a factcheck row. */
export function describeFactcheck(row: { status: string; findings: Finding[] }) {
  if (row.status === 'ok') return 'matches Wikidata'
  if (row.status === 'fixed') return 'mismatch fixed by the owner'
  const lines = row.findings.map(
    (f) =>
      `${f.check}${f.ours ? `: ours ${f.ours}` : ''}${f.ours ? ', ' : ': '}Wikidata ${f.wikidata}${f.kmOff ? ` (${f.kmOff} km off)` : ''}`,
  )
  return (row.status === 'error' ? 'not checked, ' : '') + lines.join('; ')
}
