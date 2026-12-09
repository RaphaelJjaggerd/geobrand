import { createFileRoute } from '@tanstack/react-router'

import { Today } from '~/features/play'

export const Route = createFileRoute('/')({
  component: Today,
})
