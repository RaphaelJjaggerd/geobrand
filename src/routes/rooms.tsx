import { createFileRoute } from '@tanstack/react-router'

import { askLocked, OpensAtLaunch } from '~/features/play'
import { Rooms } from '~/features/rooms'

export const Route = createFileRoute('/rooms')({
  // an invite link carries the room code; anything else in its place is ignored
  validateSearch: (search: Record<string, unknown>): { join?: string } =>
    typeof search.join === 'string' && search.join.length <= 20 ? { join: search.join } : {},
  loader: askLocked,
  component: RoomsRoute,
})

function RoomsRoute() {
  return Route.useLoaderData() ? <OpensAtLaunch title="Play friends" /> : <Rooms />
}
