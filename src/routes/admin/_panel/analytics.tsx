import { createFileRoute } from '@tanstack/react-router'

import { adminAnalytics, Analytics, analyticsFilter } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/analytics')({
  validateSearch: (search) => analyticsFilter.parse(search),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => adminAnalytics({ data: deps }),
  component: Analytics,
})
