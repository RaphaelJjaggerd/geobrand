import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { lockedUntilLaunch, OpensAtLaunch, PlayScreen } from '~/features/play'

export const Route = createFileRoute('/practice')({
  // asked first, so a locked screen never starts loading; the server refuses the play anyway
  loader: () =>
    lockedUntilLaunch().catch((error: unknown) => {
      console.error(error)
      return false
    }),
  component: Practice,
})

function Practice() {
  // a new key starts a new round, through the same free-limit check
  const [round, setRound] = useState(0)
  if (Route.useLoaderData()) return <OpensAtLaunch title="Practice" />
  return <PlayScreen key={round} practice onAgain={() => setRound((n) => n + 1)} />
}
