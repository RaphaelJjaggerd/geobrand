import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { adminActions, type AdminCaller } from '~/features/admin/admin.server'
import { fillRounds } from '~/features/play/rounds'
import { createDb } from '~/shared/db/client'
import { categories, rounds, settings, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const owner: AdminCaller = { userId: 'owner', role: 'admin', now: new Date('2026-03-10T12:00:00Z') }

beforeEach(async () => {
  await db.execute(
    sql`truncate audit_log, rounds, entries, categories, settings restart identity cascade`,
  )
  await db.delete(user)
  await db.insert(user).values({ id: 'owner', name: 'O', email: 'o@example.com', role: 'admin' })
  await db.insert(categories).values({ name: 'Food', slug: 'food', sortOrder: 1 })
})

const base = {
  name: 'Coca-Cola',
  kind: 'brand',
  label: 'Soft drinks',
  category: 'food',
  year: 1886,
  city: 'Atlanta',
  lat: 33.75,
  lon: -84.39,
  country: 'United States',
} as const

describe('hiding an entry in the admin', () => {
  it('keeps a hidden or review entry out of the next auto-fill', async () => {
    await db.insert(settings).values({ id: 1, json: { round1Date: '2026-03-01' } })
    const ids: number[] = []
    for (const tier of [1, 1, 1, 2, 2, 2, 3, 3] as const) {
      const entry = await adminActions.saveEntry(db, owner, {
        ...base,
        name: `Entry ${ids.length}`,
        tier,
      })
      ids.push(entry.id)
    }
    await adminActions.setEntryStatus(db, owner, { id: ids[0]!, status: 'hidden' })
    await adminActions.setEntryStatus(db, owner, { id: ids[3]!, status: 'review' })

    await fillRounds(db, new Date('2026-03-10T03:00:00Z'), () => 0)
    const used = (await db.select().from(rounds)).flatMap((r) => r.entryIds)
    expect(used.length).toBeGreaterThan(0)
    expect(used).not.toContain(ids[0])
    expect(used).not.toContain(ids[3])
  })
})
