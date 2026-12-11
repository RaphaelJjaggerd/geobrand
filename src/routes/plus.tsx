import { createFileRoute } from '@tanstack/react-router'

import { Plus } from '~/features/billing'

export const Route = createFileRoute('/plus')({
  component: Plus,
})
