import { createFileRoute } from '@tanstack/react-router'

import { askLocked, OpensAtLaunch, PlacesScreen } from '~/features/play'

export const Route = createFileRoute('/places')({
  loader: askLocked,
  component: Places,
})

function Places() {
  return Route.useLoaderData() ? <OpensAtLaunch title="Places" /> : <PlacesScreen />
}
