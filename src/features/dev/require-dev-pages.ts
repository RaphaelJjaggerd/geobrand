// The development pages are hidden in a production build. The end-to-end run
// builds for production too, so test mode (never set in production) shows them.
import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'

export const requireDevPages = createServerFn().handler(() => {
  if (import.meta.env.PROD && process.env.TEST_MODE !== '1') throw notFound()
})
