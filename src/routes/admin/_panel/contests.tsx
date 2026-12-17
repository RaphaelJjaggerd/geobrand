import { createFileRoute } from '@tanstack/react-router'

import { adminContests, Contests } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/contests')({
  loader: () => adminContests(),
  component: Contests,
})
