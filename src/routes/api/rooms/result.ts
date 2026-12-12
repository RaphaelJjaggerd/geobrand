import { createFileRoute } from '@tanstack/react-router'

import { roomsResultResponse } from '~/features/rooms'

export const Route = createFileRoute('/api/rooms/result')({
  server: { handlers: { POST: ({ request }) => roomsResultResponse(request) } },
})
