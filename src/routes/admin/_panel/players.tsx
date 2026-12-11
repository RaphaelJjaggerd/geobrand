import { createFileRoute } from '@tanstack/react-router'

import { adminPlayers, Players, playersFilter } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/players')({
  validateSearch: (search) => playersFilter.parse(search),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => adminPlayers({ data: deps }),
  component: Players,
})
