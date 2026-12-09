import { createFileRoute } from '@tanstack/react-router'

import { adminRounds, Rounds } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/rounds')({
  loader: () => adminRounds(),
  component: Rounds,
})
