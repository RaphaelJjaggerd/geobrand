import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createDb } from '~/shared/db/client'
import { auditLog, rooms, user } from '~/shared/db/schema'
import { databaseUrl } from '~/shared/db/url'
import type { LiveRoom, ServiceCalls } from '~/features/rooms'

import { adminActions, type AdminCaller } from './admin.server'

const db = createDb(databaseUrl())
afterAll(() => db.$client.end())

const now = new Date('2026-03-10T12:00:00Z')
const owner: AdminCaller = { userId: 'owner', role: 'admin', now }

/** A service that holds the given rooms and records the closes. */
function fakeService(live: LiveRoom[] | null) {
  const closed: number[] = []
  const service: ServiceCalls = {
    list: async () => live,
    close: async (id) => {
      closed.push(id)
      return live?.some((room) => room.id === id) ?? false
    },
  }
  return { service, closed }
}

const open = (id: number, createdAt = now) => ({
  id,
  code: `LIME-0${id}`,
  hostId: 'owner',
  mode: 'brands' as const,
  size: 4,
  roundSpec: { kind: 'normal' as const },
  createdAt,
})
const held = (id: number): LiveRoom => ({
  id,
  code: `LIME-0${id}`,
  host: 'Ann',
  players: [
    { nickname: 'Ann', connected: true },
    { nickname: 'Bea', connected: false },
  ],
  playing: false,
})
const closedAt = async (id: number) =>
  (await db.select().from(rooms)).find((room) => room.id === id)?.closedAt ?? null

beforeEach(async () => {
  await db.execute(sql`truncate audit_log, rooms restart identity cascade`)
  await db.execute(sql`delete from "user"`)
  await db
    .insert(user)
    .values({ id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'admin' })
  await db.insert(rooms).values([open(1), open(2)])
})

describe('the Rooms screen', () => {
  it('lists the rooms the service holds with what the app knows of them', async () => {
    const { service } = fakeService([held(1)])
    const listed = await adminActions.rooms(db, owner, service)
    expect(listed.reachable).toBe(true)
    expect(listed.rooms).toMatchObject([
      { id: 1, code: 'LIME-01', mode: 'brands', size: 4, playing: false },
    ])
    expect(listed.rooms[0]!.players).toHaveLength(2)
  })

  it('says so when the service did not answer', async () => {
    const { service } = fakeService(null)
    expect(await adminActions.rooms(db, owner, service)).toEqual({ reachable: false, rooms: [] })
  })

  it('closes a room in the app and the service, and audits it', async () => {
    const { service, closed } = fakeService([held(1)])
    expect(await adminActions.closeRoom(db, owner, { id: 1 }, service)).toEqual({
      disconnected: true,
    })
    expect(closed).toEqual([1])
    expect(await closedAt(1)).toEqual(now)
    expect(await closedAt(2)).toBeNull()
    const [log] = await db.select().from(auditLog)
    expect(log).toMatchObject({ action: 'room.close', target: 'room 1' })
    expect(log!.before).toMatchObject({ closedAt: null })
  })

  it('still closes the room in the app when the service did not hold it', async () => {
    const { service } = fakeService(null)
    expect(await adminActions.closeRoom(db, owner, { id: 2 }, service)).toEqual({
      disconnected: false,
    })
    expect(await closedAt(2)).toEqual(now)
  })
})

describe('the host the Rooms screen names', () => {
  it('is the service’s current host after the role was handed on, not the creator in the app’s row', async () => {
    // the app's row still has 'owner' (nickname 'Owner' below) as host; the service handed the role to Bea
    await db.update(user).set({ nickname: 'Owner' }).where(eq(user.id, owner.userId))
    const { service } = fakeService([{ ...held(1), host: 'Bea' }])
    const listed = await adminActions.rooms(db, owner, service)
    expect(listed.rooms[0]).toMatchObject({ id: 1, host: 'Bea' })
  })
})
