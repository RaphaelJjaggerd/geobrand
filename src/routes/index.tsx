import { createFileRoute } from '@tanstack/react-router'

import { runningContests } from '~/features/contests'
import { Landing, landingWanted, mapPreload, Today } from '~/features/play'

export const Route = createFileRoute('/')({
  // the globe's map starts downloading with the page, not when the globe is mounted
  head: () => ({
    links: [mapPreload],
  }),
  // asked on the server, so a visitor without an account never sees Today flash by
  loader: async () => {
    const { landing, goLiveAt, waitlist } = await landingWanted().catch((error: unknown) => {
      // Today still loads; the server refuses the play itself
      console.error(error)
      return { landing: false, goLiveAt: null, waitlist: false }
    })
    if (!landing) return { landing, goLiveAt, waitlist, contests: [] }
    // the landing page lists the running contests; without them it still shows
    const contests = await runningContests().catch((error: unknown) => {
      console.error(error)
      return []
    })
    return { landing, goLiveAt, waitlist, contests }
  },
  component: Home,
})

function Home() {
  const { landing, goLiveAt, waitlist, contests } = Route.useLoaderData()
  return landing ? (
    <Landing contests={contests} goLiveAt={goLiveAt} />
  ) : (
    <Today waitlist={waitlist} />
  )
}
