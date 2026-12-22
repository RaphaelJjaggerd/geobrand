import { createFileRoute } from '@tanstack/react-router'

import { Archive } from '~/features/archive'
import { askLocked, OpensAtLaunch } from '~/features/play'

export const Route = createFileRoute('/archive')({
  loader: askLocked,
  component: ArchivePage,
})

function ArchivePage() {
  return Route.useLoaderData() ? <OpensAtLaunch title="Archive" current="/archive" /> : <Archive />
}
