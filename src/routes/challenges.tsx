import { createFileRoute } from '@tanstack/react-router'

import { ContestsPage } from '~/features/contests'

export const Route = createFileRoute('/challenges')({
  component: ContestsPage,
})
