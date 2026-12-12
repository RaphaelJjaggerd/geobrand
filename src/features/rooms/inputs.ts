// What the browser may send to the rooms functions.
import { z } from 'zod'

export const roundSpec = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('normal') }),
  z.object({ kind: z.literal('category'), slug: z.string().min(1).max(80) }),
  z.object({ kind: z.literal('label'), label: z.string().min(1).max(80) }),
  z.object({ kind: z.literal('places') }),
  z.object({ kind: z.literal('daily'), date: z.iso.date() }),
])

export const createInput = z
  .object({
    mode: z.enum(['brands', 'places']),
    size: z.int().min(2).max(50),
    roundSpec,
  })
  .refine((room) => (room.roundSpec.kind === 'places') === (room.mode === 'places'), {
    message: 'A places room plays places',
    path: ['mode'],
  })

export const joinInput = z.object({
  code: z.string().min(1).max(20),
  nickname: z.string().trim().min(1).max(30),
})

/** The refusals; the server throws them and the screen shows them. */
export const ROOMS_OFF = 'Rooms are not open yet'
export const NEEDS_ACCOUNT = 'Hosting a room needs an account'
export const SIZE_NEEDS_PLUS = 'Rooms of more players come with Plus'
export const SPEC_NEEDS_PLUS = 'Choosing the round comes with Plus'
export const NO_ROOM = 'There is no room with that code'
export const ROOM_FULL = 'That room is full'
