import { createFileRoute } from '@tanstack/react-router'

import { PlayScreen } from '~/features/play'

export const Route = createFileRoute('/play')({
  component: PlayScreen,
})
