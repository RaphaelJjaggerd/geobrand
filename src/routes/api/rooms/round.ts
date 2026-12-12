import { createFileRoute } from '@tanstack/react-router'

import { roomsRoundResponse } from '~/features/rooms'

export const Route = createFileRoute('/api/rooms/round')({
  server: { handlers: { GET: ({ request }) => roomsRoundResponse(request) } },
})
