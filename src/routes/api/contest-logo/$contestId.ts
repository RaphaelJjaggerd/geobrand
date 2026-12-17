import { createFileRoute } from '@tanstack/react-router'

import { contestLogoResponse } from '~/features/contests'

export const Route = createFileRoute('/api/contest-logo/$contestId')({
  server: {
    handlers: {
      GET: ({ params }) => contestLogoResponse(params.contestId),
    },
  },
})
