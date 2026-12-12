import { createFileRoute } from '@tanstack/react-router'

import { roomsLeaveResponse } from '~/features/rooms'

export const Route = createFileRoute('/api/rooms/leave')({
  server: { handlers: { POST: ({ request }) => roomsLeaveResponse(request) } },
})
