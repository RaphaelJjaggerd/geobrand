import { createFileRoute } from '@tanstack/react-router'

import { LegalPage, readLegalPage } from '~/features/legal'

export const Route = createFileRoute('/privacy')({
  loader: () => readLegalPage({ data: 'privacy' }),
  component: function Privacy() {
    return <LegalPage title="Privacy" blocks={Route.useLoaderData()} />
  },
})
