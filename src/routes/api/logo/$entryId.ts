import { createFileRoute } from '@tanstack/react-router'

import { logoResponse } from '~/features/play'

export const Route = createFileRoute('/api/logo/$entryId')({
  server: {
    handlers: {
      GET: ({ params }) => logoResponse(params.entryId),
    },
  },
})
