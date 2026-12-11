import { createFileRoute } from '@tanstack/react-router'

import { adminSettings, Settings } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/settings')({
  loader: () => adminSettings(),
  component: Settings,
})
