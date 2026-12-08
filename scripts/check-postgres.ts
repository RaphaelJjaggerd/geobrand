// Fails fast, before verify.sh spends time on anything else.
import postgres from 'postgres'

import { testDatabaseUrl } from '../tests/setup/test-database-url.ts'

const url = new URL(testDatabaseUrl)
url.pathname = '/postgres' // the test database may not exist yet
const client = postgres(url.href, { max: 1, connect_timeout: 5 })
try {
  await client`select 1`
} catch (error) {
  console.error(`Postgres is not reachable (${String(error)}): start Docker Compose first`)
  process.exitCode = 1
} finally {
  await client.end()
}
