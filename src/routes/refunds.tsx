import { createFileRoute } from '@tanstack/react-router'

import { LegalPage, refunds } from '~/features/legal'

export const Route = createFileRoute('/refunds')({
  component: () => <LegalPage doc={refunds} />,
})
