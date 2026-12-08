import { createFileRoute } from '@tanstack/react-router'

// 1A.2 adds the database check.
export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: () => Response.json({ status: 'ok' }),
    },
  },
})
