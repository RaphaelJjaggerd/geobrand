import { createFileRoute } from '@tanstack/react-router'

import { PlayScreen } from '~/features/play'

export const Route = createFileRoute('/practice')({
  component: Practice,
})

function Practice() {
  return <PlayScreen practice />
}
