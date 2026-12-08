// Runs before the server: by plain `node` in `pnpm dev`, bundled into
// `.output/migrate.mjs` by `pnpm build`. Hence the `.ts` import paths.
import { migrateDatabase } from './migrate.ts'
import { databaseUrl } from './url.ts'

await migrateDatabase(databaseUrl())
console.log('Migrations applied')
