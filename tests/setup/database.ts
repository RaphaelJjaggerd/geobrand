// Creates the test database if it is missing, then migrates it.
import postgres from 'postgres'

import { migrateDatabase } from '../../src/shared/db/migrate'
import { testDatabaseUrl } from './test-database-url'

export default async function setup() {
  const url = new URL(testDatabaseUrl)
  const name = url.pathname.slice(1)
  url.pathname = '/postgres'
  const admin = postgres(url.href, { max: 1, connect_timeout: 5 })
  try {
    const found = await admin`select 1 from pg_database where datname = ${name}`
    if (found.length === 0) await admin`create database ${admin(name)}`
  } catch (error) {
    throw new Error('Postgres is not reachable: start Docker Compose first', { cause: error })
  } finally {
    await admin.end()
  }
  await migrateDatabase(testDatabaseUrl)
}
