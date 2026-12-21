import { createFileRoute } from '@tanstack/react-router'

// The old list link: it moves to the challenges page for good.
export const Route = createFileRoute('/contests')({
  server: {
    handlers: {
      GET: () => new Response(null, { status: 301, headers: { location: '/challenges' } }),
    },
  },
})
