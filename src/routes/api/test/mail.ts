import { createFileRoute } from '@tanstack/react-router'

import { readTestMail } from '~/features/dev'

export const Route = createFileRoute('/api/test/mail')({
  server: {
    handlers: {
      GET: ({ request }) => readTestMail(request),
    },
  },
})
