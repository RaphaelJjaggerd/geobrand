// Asking for a factcheck run: one job on the `factcheck` queue (PRD §3.10), which the
// worker in `src/jobs.ts` picks up. Relative imports only: Nitro bundles `jobs.ts`.
import { PgBoss } from 'pg-boss'

export const FACTCHECK_QUEUE = 'factcheck'
/**
 * A full run on a cold cache is about 1,326 entries x two requests x 0.4 s of waiting,
 * plus network time, so pg-boss's 15 minute default expiry would fail it and retry it.
 * 4 hours covers it with room; a failed run is not retried (the cache makes a rerun cheap).
 */
export const FACTCHECK_JOB_OPTIONS = { expireInSeconds: 4 * 3600, retryLimit: 0 }
/**
 * `facts`: fill the missing short facts from Wikipedia instead of checking; `adminId` is who
 * asked, for the fill's audit row.
 */
export type FactcheckJob = { ids?: number[]; facts?: boolean; adminId?: string }

/** Sends a job from a short-lived pg-boss that does not run the schedule or the supervisor. */
export async function enqueueFactcheck(url: string, job: FactcheckJob = {}) {
  const boss = new PgBoss({ connectionString: url, schedule: false, supervise: false })
  boss.on('error', (error) => console.error('jobs:', error))
  await boss.start()
  try {
    await boss.createQueue(FACTCHECK_QUEUE)
    return await boss.send(FACTCHECK_QUEUE, job, FACTCHECK_JOB_OPTIONS)
  } finally {
    await boss.stop({ graceful: false })
  }
}
