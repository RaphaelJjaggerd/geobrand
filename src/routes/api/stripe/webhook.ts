import { createFileRoute } from '@tanstack/react-router'

import { stripeWebhookResponse } from '~/features/billing'

export const Route = createFileRoute('/api/stripe/webhook')({
  server: { handlers: { POST: ({ request }) => stripeWebhookResponse(request) } },
})
