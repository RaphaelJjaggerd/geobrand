import { createFileRoute } from '@tanstack/react-router'

import { auth } from '~/features/account'

// The address of Admin, for admins only (PRD §3.9); everyone else is sent null. It only
// draws a link: every admin server function still checks the role itself.
export const Route = createFileRoute('/api/admin-link')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = await auth().api.getSession({ headers: request.headers })
        return Response.json(
          { href: session?.user.role === 'admin' ? '/admin' : null },
          { headers: { 'cache-control': 'private, no-store' } },
        )
      },
    },
  },
})
