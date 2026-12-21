import { createFileRoute } from '@tanstack/react-router'

import { lockedUntilLaunch, OpensAtLaunch, PlacesScreen } from '~/features/play'

export const Route = createFileRoute('/places')({
  // asked first, so a locked screen never starts loading; the server refuses the play anyway
  loader: () =>
    lockedUntilLaunch().catch((error: unknown) => {
      console.error(error)
      return false
    }),
  component: Places,
})

function Places() {
  return Route.useLoaderData() ? <OpensAtLaunch title="Places" /> : <PlacesScreen />
}
