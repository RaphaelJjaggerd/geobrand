import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { rooms, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'

import type { ServiceCalls } from './service-calls.server'
import { closeStaleRooms } from './stale-rooms.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const now = new Date('2026-03-10T12:00:00Z')
const open = (id: number, createdAt: Date) => ({
  id,
  code: `LIME-0${id}`,
  hostId: 'owner',
  mode: 'brands' as const,
  size: 4,
  roundSpec: { kind: 'normal' as const },
  createdAt,
})
const closedAt = async (id: number) =>
  (await db.select().from(rooms)).find((room) => room.id === id)?.closedAt ?? null

beforeEach(async () => {
  await db.execute(sql`truncate rooms restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' })
})

describe('the nightly close step', () => {
  it('closes rooms open for more than a day, and only those', async () => {
    const day = 86_400_000
    await db
      .insert(rooms)
      .values([
        open(1, now),
        { ...open(3, new Date(now.getTime() - day - 1000)), code: 'OLD-03' },
        { ...open(4, new Date(now.getTime() - day + 60_000)), code: 'NEW-04' },
      ])
    const closed: number[] = []
    const service: ServiceCalls = {
      list: async () => [],
      close: async (id) => !!closed.push(id),
    }
    expect(await closeStaleRooms(db, now, service)).toBe(1)
    expect(closed).toEqual([3])
    expect(await closedAt(3)).toEqual(now)
    expect(await closedAt(4)).toBeNull()
    expect(await closedAt(1)).toBeNull()
  })
})
