import { createFileRoute } from '@tanstack/react-router'

import { paystackWebhookResponse } from '~/features/billing'

export const Route = createFileRoute('/api/paystack/webhook')({
  server: { handlers: { POST: ({ request }) => paystackWebhookResponse(request) } },
})
