import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { PlayScreen } from '~/features/play'

export const Route = createFileRoute('/practice')({
  component: Practice,
})

function Practice() {
  // a new key starts a new round, through the same free-limit check
  const [round, setRound] = useState(0)
  return <PlayScreen key={round} practice onAgain={() => setRound((n) => n + 1)} />
}
