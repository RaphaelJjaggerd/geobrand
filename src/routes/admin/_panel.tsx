// Layout of every admin page but the sign-in. Anyone who is not an admin gets a 404.
import { createFileRoute, notFound } from '@tanstack/react-router'

import { adminMe, AdminLayout } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel')({
  beforeLoad: async () => ({
    admin: await adminMe().catch((error: unknown) => {
      // only a refusal is a 404; a database outage stays an error
      if (error instanceof Error && /^Not (allowed|signed in)$/.test(error.message))
        throw notFound()
      throw error
    }),
  }),
  component: function Panel() {
    const { admin } = Route.useRouteContext()
    return <AdminLayout email={admin.email} />
  },
})
