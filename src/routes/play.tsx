import { createFileRoute } from '@tanstack/react-router'

import { PlayBare } from '~/features/play'

export const Route = createFileRoute('/play')({
  component: PlayBare,
})
