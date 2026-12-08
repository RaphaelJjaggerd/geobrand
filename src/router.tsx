import * as Sentry from '@sentry/tanstackstart-react'
import { createRouter } from '@tanstack/react-router'

import { routeTree } from './routeTree.gen'

export function getRouter() {
  const router = createRouter({ routeTree, scrollRestoration: true })
  // Browser side of Sentry. The DSN is fixed at build time; none means off.
  const dsn = import.meta.env.VITE_SENTRY_DSN
  if (!router.isServer && dsn) Sentry.init({ dsn })
  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
