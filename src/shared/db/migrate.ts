import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

/** Applies the migrations in `drizzle/`, found from the working directory. */
export async function migrateDatabase(url: string) {
  // onnotice: Postgres reports "already exists, skipping" on every later start.
  const client = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} })
  try {
    await migrate(drizzle(client), { migrationsFolder: 'drizzle' })
  } finally {
    await client.end()
  }
}
