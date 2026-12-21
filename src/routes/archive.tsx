import { createFileRoute } from '@tanstack/react-router'

import { Archive } from '~/features/archive'
import { lockedUntilLaunch, OpensAtLaunch } from '~/features/play'

export const Route = createFileRoute('/archive')({
  // asked first, so a locked screen never starts loading; the server refuses the play anyway
  loader: () =>
    lockedUntilLaunch().catch((error: unknown) => {
      console.error(error)
      return false
    }),
  component: ArchivePage,
})

function ArchivePage() {
  return Route.useLoaderData() ? <OpensAtLaunch title="Archive" current="/archive" /> : <Archive />
}
