import { describe, expect, test } from 'vitest'

import { createDb } from '~/shared/db/client'

import journal from '../../../drizzle/meta/_journal.json'

import { checkHealth } from '.'

describe('checkHealth', () => {
  test('reports the database up when it answers', async () => {
    expect(await checkHealth()).toEqual({ status: 'ok', database: 'up' })
  })

  test('reports the database down when it cannot be reached', async () => {
    const unreachable = createDb('postgres://geobrand:geobrand@127.0.0.1:1/geobrand')

    expect(await checkHealth(unreachable)).toEqual({ status: 'error', database: 'down' })
  })

  test('runs against the migrated test database', async () => {
    const { sql } = await import('drizzle-orm')
    const { db } = await import('~/shared/db/client')

    const [row] = await db().execute(
      sql`select current_database() as name,
            (select count(*)::int from drizzle.__drizzle_migrations) as migrations`,
    )

    expect(row).toEqual({ name: 'geobrand_test', migrations: journal.entries.length })
  })
})
