// `pnpm factcheck [id ...]`: checks all entries (or those ids) against Wikidata and
// prints the summary; the differences are in the review queue. WIKIDATA_CONTACT is the
// contact sent in the User-Agent (an email or a URL); none is sent when it is unset.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'

import { runFactcheck } from '../src/features/factcheck/check.server.ts'
import { databaseUrl } from '../src/shared/db/url.ts'

const ids = process.argv.slice(2).map(Number)
if (ids.some((n) => !Number.isInteger(n))) {
  console.error('Usage: pnpm factcheck [entry id ...]')
  process.exit(1)
}
const client = postgres(databaseUrl(), { connect_timeout: 5 })
const summary = await runFactcheck(drizzle(client), {
  ids: ids.length ? ids : undefined,
  contact: process.env.WIKIDATA_CONTACT,
  onProgress: (n, of) => process.stdout.write(`\r${n}/${of} checked   `),
})
await client.end()
console.log(
  `\nChecked ${summary.checked}: ${summary.mismatches} to look at in the review queue, ` +
    `${summary.errors} not checked (errors), ${summary.domainsFilled} brands got a domain.`,
)
