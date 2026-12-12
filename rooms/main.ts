// The service's entry point: `pnpm rooms:build` bundles it with core and the geo engine into
// `rooms/dist/rooms.mjs`, the one file its image runs.
import process from 'node:process'

import { appAt } from './app.ts'
import { createService } from './service.ts'

const secret = process.env.ROOMS_SECRET
const appUrl = process.env.APP_URL
if (!secret) throw new Error('ROOMS_SECRET is not set')
if (!appUrl) throw new Error('APP_URL is not set')

const port = Number(process.env.PORT ?? 3200)
// how long a reveal stays before the next entry; the smoke run shortens it
const revealMs = process.env.ROOMS_REVEAL_MS ? Number(process.env.ROOMS_REVEAL_MS) : undefined
if (revealMs !== undefined && !(revealMs > 0))
  throw new Error(
    `ROOMS_REVEAL_MS must be a positive number of milliseconds, not "${process.env.ROOMS_REVEAL_MS}"`,
  )
createService({ secret, app: appAt(appUrl, secret), revealMs }).listen(port, () =>
  console.log(`rooms service on ${port}`),
)
