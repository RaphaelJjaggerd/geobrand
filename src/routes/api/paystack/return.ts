import { createFileRoute } from '@tanstack/react-router'

import { paystackReturnResponse } from '~/features/billing'

export const Route = createFileRoute('/api/paystack/return')({
  server: { handlers: { GET: ({ request }) => paystackReturnResponse(request) } },
})
