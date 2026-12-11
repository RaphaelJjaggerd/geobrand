import { createFileRoute } from '@tanstack/react-router'

import { adminAnalytics, Analytics } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/analytics')({
  loader: () => adminAnalytics(),
  component: Analytics,
})
