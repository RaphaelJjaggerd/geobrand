// The server start hook (PRD §3.10).
import { definePlugin } from 'nitro'

import { startJobs } from './jobs.ts'

// on globalThis, so a `pnpm dev` reload does not start a second one
const started = globalThis as { jobsStarted?: boolean }

export default definePlugin(() => {
  if (started.jobsStarted) return
  started.jobsStarted = true
  // not awaited: Nitro holds requests until its plugins resolve
  startJobs().catch((error) => console.error('jobs: did not start', error))
})
