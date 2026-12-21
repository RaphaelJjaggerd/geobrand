import { createFileRoute, redirect } from '@tanstack/react-router'

import { ContestPage } from '~/features/contests'

export const Route = createFileRoute('/challenge/$code')({
  // a join code is at most 20 characters; a longer one names nothing, so home is shown
  beforeLoad: ({ params }) => {
    if (params.code.length > 20) throw redirect({ to: '/' })
  },
  component: ContestPage,
})
