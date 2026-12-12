import { createFileRoute } from '@tanstack/react-router'

import { roomsClosedResponse } from '~/features/rooms'

export const Route = createFileRoute('/api/rooms/close')({
  server: { handlers: { POST: ({ request }) => roomsClosedResponse(request) } },
})
