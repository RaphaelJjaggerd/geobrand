// Asking for a factcheck run: one job on the `factcheck` queue (PRD §3.10), which the
// worker in `src/jobs.ts` picks up. Relative imports only: Nitro bundles `jobs.ts`.
import { PgBoss } from 'pg-boss'

export const FACTCHECK_QUEUE = 'factcheck'
export type FactcheckJob = { ids?: number[] }

/** Sends a job from a short-lived pg-boss that does not run the schedule or the supervisor. */
export async function enqueueFactcheck(url: string, job: FactcheckJob = {}) {
  const boss = new PgBoss({ connectionString: url, schedule: false, supervise: false })
  boss.on('error', (error) => console.error('jobs:', error))
  await boss.start()
  try {
    await boss.createQueue(FACTCHECK_QUEUE)
    return await boss.send(FACTCHECK_QUEUE, job)
  } finally {
    await boss.stop({ graceful: false })
  }
}
