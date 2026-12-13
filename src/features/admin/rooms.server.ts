// The Rooms screen's actions (PRD §3.9): the live rooms, and closing one. The service holds
// who is connected; the app holds the room row, so a close does both.
import { and, eq, inArray, isNull } from 'drizzle-orm'

import { rooms, user } from '~/shared/db/schema'
import { serviceCalls, type ServiceCalls } from '~/features/rooms'

import { audited, requireAdmin, type AdminCaller, type Db } from './guard.server'

export const roomActions = {
  /** The rooms the service holds, with what the app knows of each. `reachable` is false when the service did not answer. */
  async rooms(db: Db, caller: AdminCaller, service: ServiceCalls = serviceCalls()) {
    requireAdmin(caller)
    const live = await service.list()
    if (!live) return { reachable: false, rooms: [] }
    const rows = live.length
      ? await db
          .select({
            id: rooms.id,
            mode: rooms.mode,
            size: rooms.size,
            host: user.nickname,
            createdAt: rooms.createdAt,
          })
          .from(rooms)
          .leftJoin(user, eq(user.id, rooms.hostId))
          .where(
            inArray(
              rooms.id,
              live.map((room) => room.id),
            ),
          )
      : []
    const known = new Map(rows.map((row) => [row.id, row]))
    return {
      reachable: true,
      rooms: live.map((room) => {
        const row = known.get(room.id)
        return {
          ...room,
          mode: row?.mode ?? null,
          size: row?.size ?? null,
          // the service's host: the app's hostId stays with the creator after a hand-on; the row
          // only stands in for a service that does not send `host`
          host: room.host === undefined ? (row?.host ?? null) : room.host,
          createdAt: row?.createdAt.toISOString() ?? null,
        }
      }),
    }
  },

  /**
   * Closes the room in the app and drops it from the service, which disconnects its players.
   * `disconnected` is false when the service could not be reached or did not hold the room.
   */
  async closeRoom(
    db: Db,
    caller: AdminCaller,
    input: { id: number },
    service: ServiceCalls = serviceCalls(),
  ) {
    requireAdmin(caller)
    await audited(db, caller, {
      action: 'room.close',
      target: `room ${input.id}`,
      read: async (tx) => {
        const [row] = await tx
          .select({ code: rooms.code, closedAt: rooms.closedAt })
          .from(rooms)
          .where(eq(rooms.id, input.id))
        return row ? { code: row.code, closedAt: row.closedAt?.toISOString() ?? null } : null
      },
      write: (tx) =>
        tx
          .update(rooms)
          .set({ closedAt: caller.now })
          .where(and(eq(rooms.id, input.id), isNull(rooms.closedAt))),
    })
    return { disconnected: await service.close(input.id) }
  },
}
