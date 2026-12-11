import { createFileRoute } from '@tanstack/react-router'

import { adminOverview, Overview } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/')({
  loader: () => adminOverview(),
  component: Overview,
})
