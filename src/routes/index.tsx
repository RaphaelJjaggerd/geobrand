import { createFileRoute } from '@tanstack/react-router'

import { Landing, landingWanted, Today } from '~/features/play'

export const Route = createFileRoute('/')({
  // asked on the server, so a visitor without an account never sees Today flash by
  loader: () =>
    landingWanted().catch((error: unknown) => {
      // Today still loads; the server refuses the play itself
      console.error(error)
      return false
    }),
  component: Home,
})

function Home() {
  return Route.useLoaderData() ? <Landing /> : <Today />
}
