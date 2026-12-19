import { createFileRoute } from '@tanstack/react-router'

import { setTestPreview } from '~/features/dev'

export const Route = createFileRoute('/api/test/preview')({
  server: {
    handlers: {
      POST: ({ request }) => setTestPreview(request),
    },
  },
})
