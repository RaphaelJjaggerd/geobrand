import { createFileRoute, redirect } from '@tanstack/react-router'

import { adminPlayer, adminPlayerPlus, Player, playerId } from '~/features/admin'

// an id that names no player, or could not name one, goes back to the list
const toList = () => redirect({ to: '/admin/players', search: { page: 1 } })

export const Route = createFileRoute('/admin/_panel/player/$id')({
  loader: ({ params }) => {
    if (!playerId.safeParse(params).success) throw toList()
    const id = { id: params.id }
    return Promise.all([adminPlayer({ data: id }), adminPlayerPlus({ data: id })])
      .then(([player, plus]) => ({ ...player, plus }))
      .catch((error: unknown) => {
        if (error instanceof Error && error.message === 'No such player') throw toList()
        throw error
      })
  },
  component: Player,
})
