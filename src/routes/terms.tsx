import { createFileRoute } from '@tanstack/react-router'

import { LegalPage, readLegalPage } from '~/features/legal'

export const Route = createFileRoute('/terms')({
  loader: () => readLegalPage({ data: 'terms' }),
  component: function Terms() {
    return <LegalPage title="Terms" blocks={Route.useLoaderData()} />
  },
})
