import { createFileRoute } from '@tanstack/react-router'

// The old link, printed before the name changed: it moves to the challenge page for good.
export const Route = createFileRoute('/contest/$code')({
  server: {
    handlers: {
      GET: ({ params }) =>
        new Response(null, {
          status: 301,
          headers: { location: `/challenge/${encodeURIComponent(params.code)}` },
        }),
    },
  },
})
