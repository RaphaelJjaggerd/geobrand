// The rooms table (PRD §3.3). drizzle-kit reads this file, so no `~/` imports.
import { sql } from 'drizzle-orm'
import { integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'

import { at, createdAt, id } from '../../shared/db/columns.ts'
import { user } from '../../shared/db/schema.ts'
import { ROOM_MODES, type RoundSpec } from './inputs.ts'

/**
 * A room. `hostId` is nulled when the host's account is deleted: the room stays, without a
 * host. `players` holds the user id of each seat handed out, the host's first, so the app can
 * hold a Free room to its size before the rooms service (7.2b) counts live connections.
 */
export const rooms = pgTable(
  'rooms',
  {
    id: id(),
    code: text('code').notNull(),
    hostId: text('host_id').references(() => user.id, { onDelete: 'set null' }),
    mode: text('mode', { enum: ROOM_MODES }).notNull(),
    size: integer('size').notNull(),
    roundSpec: jsonb('round_spec').$type<RoundSpec>().notNull(),
    players: text('players')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    closedAt: at('closed_at'),
  },
  (table) => [
    // a code is reused once its room has closed
    uniqueIndex('rooms_open_code_idx')
      .on(table.code)
      .where(sql`${table.closedAt} is null`),
  ],
)

/**
 * One player's place in a finished game (PRD §3.3). `userId` is nulled when the account is
 * deleted: the result stays. A room that plays again adds a new set of rows.
 */
export const roomResults = pgTable('room_results', {
  id: id(),
  roomId: integer('room_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  nickname: text('nickname').notNull(),
  total: integer('total').notNull(),
  place: integer('place').notNull(),
  createdAt: createdAt(),
})
