import { createFileRoute, redirect } from '@tanstack/react-router'

import { adminPlayer, Player } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/player/$id')({
  loader: ({ params }) =>
    adminPlayer({ data: { id: params.id } }).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'No such player')
        throw redirect({ to: '/admin/players', search: { page: 1 } })
      throw error
    }),
  component: Player,
})
