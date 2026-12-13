import { createFileRoute } from '@tanstack/react-router'

import { LegalPage, readLegalPage } from '~/features/legal'

export const Route = createFileRoute('/refunds')({
  loader: () => readLegalPage({ data: 'refunds' }),
  component: function Refunds() {
    return <LegalPage title="Refunds" blocks={Route.useLoaderData()} />
  },
})
