import { createFileRoute } from '@tanstack/react-router'

import { AdminRooms, adminRooms } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/rooms')({
  loader: () => adminRooms(),
  component: AdminRooms,
})
