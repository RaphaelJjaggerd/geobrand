// `pnpm db:seed`: loads data/entries.json into an empty database and prints what
// the owner has to look at.
import { readFileSync } from 'node:fs'

import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'

import { databaseUrl } from '../src/shared/db/url.ts'
import { loadGeo } from '../src/shared/geo/engine/load-file.ts'
import { seedDatabase, type SeedEntry } from './seed-database.ts'

const file = JSON.parse(
  readFileSync(new URL('../data/entries.json', import.meta.url), 'utf8'),
) as SeedEntry[]
const client = postgres(databaseUrl(), { connect_timeout: 5 })
const { inserted, refused, regionChanges } = await seedDatabase(
  drizzle(client),
  file,
  loadGeo(),
  new Date(),
)
await client.end()

if (!inserted) console.log('Entries are already there; nothing was changed.')
else {
  console.log(`Seeded ${inserted} entries.`)
  console.log(`\nRegions that differ from the file (${regionChanges.length}):`)
  for (const c of regionChanges) console.log(`  ${c.name} (${c.place}): ${c.from} -> ${c.to}`)
  console.log(`\nRefused locations, entry set to review (${refused.length}):`)
  for (const r of refused)
    console.log(`  ${r.name} (${r.place}): ${r.city}, ${r.country} -> ${r.found ?? 'sea'}`)
}
