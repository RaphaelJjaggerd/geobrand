import * as Sentry from '@sentry/tanstackstart-react'

/** Does nothing without `SENTRY_DSN` (PRD D10). */
export function initServerSentry() {
  const dsn = process.env.SENTRY_DSN
  if (dsn) Sentry.init({ dsn })
}
