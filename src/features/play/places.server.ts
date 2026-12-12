// Places practice on the server (PRD §3.5): the places to pick from, and a finished round's total.
// The round itself is picked and scored in the browser; the play is started by `startRound`.
import { and, eq, isNull } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { hasPlus } from '~/shared/db/plus'
import { placesSet } from '~/shared/db/places-set'

import { finishPlacesInput } from './inputs'
import { plays } from './schema'

type Db = PostgresJsDatabase<Record<string, unknown>>

export { placesSet }

/** Whether the player has Plus, which lifts the places round's one free hint (PRD §3.4). */
export const placesPlus = (db: Db, { userId, now }: { userId: string; now: Date }) =>
  hasPlus(db, userId, now)

/** Saves the total the browser counted, once, and ends the play. The total is untrusted. */
export async function finishPlaces(
  db: Db,
  { userId, now }: { userId: string; now: Date },
  input: unknown,
) {
  const { playId, total } = finishPlacesInput.parse(input)
  const done = await db
    .update(plays)
    .set({ total, finishedAt: now })
    .where(
      and(
        eq(plays.id, playId),
        eq(plays.userId, userId),
        eq(plays.mode, 'places'),
        isNull(plays.finishedAt),
      ),
    )
    .returning({ id: plays.id })
  if (!done.length) throw new Error('No unfinished places round')
  return { total }
}
