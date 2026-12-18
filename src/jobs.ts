// pg-boss and the jobs of PRD §3.10, started by the Nitro plugin in
// `jobs-plugin.ts`. Bundled by Nitro, not by Start, so no `~/` imports.
import { PgBoss } from 'pg-boss'

import { deleteStaleGuests } from './features/account/stale-guests.server.ts'
import { runFactcheck } from './features/factcheck/check.server.ts'
import { FACTCHECK_QUEUE, type FactcheckJob } from './features/factcheck/queue.server.ts'
import { settleContests } from './features/contests/winners.server.ts'
import { serviceCalls } from './features/rooms/service-calls.server.ts'
import { closeStaleRooms } from './features/rooms/stale-rooms.server.ts'
import { fillRounds } from './features/play/rounds.ts'
import { rollUp } from './features/stats/rollup.server.ts'
import { createDb } from './shared/db/client.ts'
import { databaseUrl } from './shared/db/url.ts'

const NIGHTLY = 'nightly'
// its own queue: the rounds step also runs at app start, this only at night
const NIGHTLY_STATS = 'nightly-stats'

export async function startJobs(url = databaseUrl()) {
  const boss = new PgBoss(url)
  boss.on('error', (error) => console.error('jobs:', error))
  await boss.start()
  const db = createDb(url)

  await boss.createQueue(NIGHTLY)
  await boss.work(NIGHTLY, async () => {
    try {
      await fillRounds(db, new Date())
    } catch (error) {
      console.error('jobs: nightly failed', error)
      throw error
    }
  })
  await boss.schedule(NIGHTLY, '0 3 * * *', null, { tz: 'UTC' })
  await boss.send(NIGHTLY) // once at app start

  await boss.createQueue(NIGHTLY_STATS)
  await boss.work(NIGHTLY_STATS, async () => {
    try {
      const now = new Date()
      // first, so the day is counted while its guests are all still there
      await rollUp(db, now)
      await deleteStaleGuests(db, now)
      // its own try: a failure settling contests must not fail the stats above
      try {
        await settleContests(db, now)
      } catch (error) {
        console.error('jobs: settling contests failed', error)
      }
      // its own try: a missing ROOMS_URL must not fail the stats above
      try {
        await closeStaleRooms(db, now, serviceCalls())
      } catch (error) {
        console.error('jobs: closing stale rooms failed', error)
      }
    } catch (error) {
      console.error('jobs: nightly stats failed', error)
      throw error
    }
  })
  await boss.schedule(NIGHTLY_STATS, '0 3 * * *', null, { tz: 'UTC' })

  await boss.createQueue(FACTCHECK_QUEUE)
  // the end-to-end servers turn the worker off: it would call the real Wikidata
  if (process.env.FACTCHECK_WORKER !== 'off') {
    await boss.work<FactcheckJob>(FACTCHECK_QUEUE, async ([job]) => {
      try {
        const summary = await runFactcheck(db, {
          ids: job?.data?.ids,
          contact: process.env.WIKIDATA_CONTACT,
        })
        console.log('jobs: factcheck', summary)
      } catch (error) {
        console.error('jobs: factcheck failed', error)
        throw error
      }
    })
  }
}
