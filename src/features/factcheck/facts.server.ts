// Fills the short fact of an entry (PRD §3.3, §3.9) from the English Wikipedia summary of
// the Wikidata item the factcheck matched. Only an entry with no fact gets one, so a fact
// the admin wrote is never touched; an entry the factcheck did not match cleanly is skipped,
// since a mismatch may be another thing of the same name.
import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm'

import { entries, factchecks } from '../../shared/db/schema.ts'
import { wikidata, type Db, type WikidataOptions } from './wikidata.ts'

/** The longest fact an entry holds, in characters. */
export const FACT_MAX = 200

/** The first one or two sentences of a summary, in at most `FACT_MAX` characters. */
export function factFrom(extract: string): string | null {
  const text = extract.replace(/\s+/g, ' ').trim()
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
  const first = sentences[0] ?? ''
  if (!first) return null
  if (first.length > FACT_MAX) {
    const cut = first.slice(0, FACT_MAX - 1)
    return cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length) + '…'
  }
  const second = sentences[1]
  return second && first.length + 1 + second.length <= FACT_MAX ? `${first} ${second}` : first
}

export type FillSummary = { filled: number; skipped: number; errors: number }

export async function fillFacts(
  db: Db,
  options: WikidataOptions & {
    ids?: number[]
    onProgress?: (n: number, of: number) => void
  } = {},
): Promise<FillSummary> {
  const client = wikidata(db, options)
  const rows = await db
    .select({ id: entries.id, item: factchecks.item })
    .from(entries)
    .innerJoin(factchecks, eq(factchecks.entryId, entries.id))
    .where(
      and(
        or(isNull(entries.fact), eq(entries.fact, '')),
        eq(factchecks.status, 'ok'),
        isNotNull(factchecks.item),
        options.ids ? inArray(entries.id, options.ids) : undefined,
      ),
    )
    .orderBy(asc(entries.id))
  const summary: FillSummary = { filled: 0, skipped: 0, errors: 0 }
  for (const [i, row] of rows.entries()) {
    try {
      const page = await client.summary(row.item!)
      const fact = page ? factFrom(page.extract) : null
      if (!page || !fact) summary.skipped++
      else {
        // never over a fact written since the entry was read
        const done = await db
          .update(entries)
          .set({ fact, factSource: page.page })
          .where(and(eq(entries.id, row.id), or(isNull(entries.fact), eq(entries.fact, ''))))
          .returning({ id: entries.id })
        if (done.length) summary.filled++
        else summary.skipped++
      }
    } catch {
      summary.errors++
    }
    options.onProgress?.(i + 1, rows.length)
  }
  return summary
}
