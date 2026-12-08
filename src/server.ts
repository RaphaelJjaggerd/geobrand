import { wrapFetchWithSentry } from '@sentry/tanstackstart-react'
import handler, { createServerEntry } from '@tanstack/react-start/server-entry'

import { initServerSentry } from '~/shared/platform/sentry-server'

initServerSentry()

export default createServerEntry(
  wrapFetchWithSentry({
    fetch: (request: Request) => handler.fetch(request),
  }),
)
