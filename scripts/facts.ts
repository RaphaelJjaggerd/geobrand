// `pnpm facts [id ...]`: fills the missing short facts of the entries (or those ids) from
// their Wikipedia summaries, for entries the factcheck matched. A fact already there is
// never changed. WIKIDATA_CONTACT is the contact sent in the User-Agent.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'

import { fillFacts } from '../src/features/factcheck/facts.server.ts'
import { databaseUrl } from '../src/shared/db/url.ts'

const ids = process.argv.slice(2).map(Number)
if (ids.some((n) => !Number.isInteger(n))) {
  console.error('Usage: pnpm facts [entry id ...]')
  process.exit(1)
}
const client = postgres(databaseUrl(), { connect_timeout: 5 })
const summary = await fillFacts(drizzle(client), {
  ids: ids.length ? ids : undefined,
  contact: process.env.WIKIDATA_CONTACT,
  onProgress: (n, of) => process.stdout.write(`\r${n}/${of} done   `),
})
await client.end()
console.log(
  `\nFilled ${summary.filled}, skipped ${summary.skipped} (no Wikipedia page), ${summary.errors} errors.`,
)
