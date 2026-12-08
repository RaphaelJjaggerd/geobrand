// Creates the database the end-to-end run uses, if it is missing. Run by smoke.sh.
import postgres from 'postgres'

import { databaseUrl } from '../src/shared/db/url.ts'

const url = new URL(databaseUrl())
const name = url.pathname.slice(1)
url.pathname = '/postgres'
const admin = postgres(url.href, { max: 1, connect_timeout: 5 })
try {
  const found = await admin`select 1 from pg_database where datname = ${name}`
  if (found.length === 0) await admin`create database ${admin(name)}`
} catch (error) {
  console.error(`Postgres is not reachable (${String(error)}): start Docker Compose first`)
  process.exitCode = 1
} finally {
  await admin.end()
}
