import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'

import * as schema from './schema'
import { databaseUrl } from './url'

export const createDb = (url: string) => drizzle(postgres(url, { connect_timeout: 5 }), { schema })

let shared: ReturnType<typeof createDb> | undefined

/** The app's one client. Opens no connection until the first query. */
export const db = () => (shared ??= createDb(databaseUrl()))
