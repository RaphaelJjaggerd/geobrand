import { createFileRoute, redirect } from '@tanstack/react-router'

import { adminPlayer, Player, playerId } from '~/features/admin'

// an id that names no player, or could not name one, goes back to the list
const toList = () => redirect({ to: '/admin/players', search: { page: 1 } })

export const Route = createFileRoute('/admin/_panel/player/$id')({
  loader: ({ params }) => {
    if (!playerId.safeParse(params).success) throw toList()
    return adminPlayer({ data: { id: params.id } }).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'No such player') throw toList()
      throw error
    })
  },
  component: Player,
})
