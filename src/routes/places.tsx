import { createFileRoute } from '@tanstack/react-router'

import { PlacesScreen } from '~/features/play'

export const Route = createFileRoute('/places')({
  component: PlacesScreen,
})
