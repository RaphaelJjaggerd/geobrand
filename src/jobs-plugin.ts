// The server start hook (PRD §3.10).
import { definePlugin } from 'nitro'

import { startJobs } from './jobs.ts'

// on globalThis, so a `pnpm dev` reload does not start a second one
const started = globalThis as { jobsStarted?: boolean }

export default definePlugin(() => {
  // the app a test starts (`tests/setup/auth-app.ts`): a job would read the tables it truncates
  if (process.env.JOBS === 'off' || started.jobsStarted) return
  started.jobsStarted = true
  // not awaited: Nitro holds requests until its plugins resolve
  startJobs().catch((error) => console.error('jobs: did not start', error))
})
