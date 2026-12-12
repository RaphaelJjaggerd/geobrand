import { createFileRoute } from '@tanstack/react-router'

import { roomsRoomResponse } from '~/features/rooms'

export const Route = createFileRoute('/api/rooms/room')({
  server: { handlers: { GET: ({ request }) => roomsRoomResponse(request) } },
})
