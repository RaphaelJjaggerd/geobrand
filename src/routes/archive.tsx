import { createFileRoute } from '@tanstack/react-router'

import { Archive } from '~/features/archive'

export const Route = createFileRoute('/archive')({
  component: Archive,
})
