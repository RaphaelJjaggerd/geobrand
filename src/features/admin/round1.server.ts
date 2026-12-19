// Moving the Round 1 date: used by the Settings save and by going live, so the two cannot drift.
import { sql } from 'drizzle-orm'

import { rounds } from '~/shared/db/schema'

import type { Db } from './guard.server'

/** Takes the rounds lock, so a nightly fill never numbers from the old date. Call first in the transaction. */
export const lockRounds = (tx: Db) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('rounds'))`)

/** Each round's number counts from the Round 1 date, so a moved date renumbers them all. */
export const renumberRounds = (tx: Db, round1Date: string) =>
  tx.update(rounds).set({ number: sql`(${rounds.date} - ${round1Date}::date) + 1` })
