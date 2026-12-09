import { createFileRoute } from '@tanstack/react-router'

import { setTestClock } from '~/features/dev'

export const Route = createFileRoute('/api/test/clock')({
  server: {
    handlers: {
      POST: ({ request }) => setTestClock(request),
    },
  },
})
