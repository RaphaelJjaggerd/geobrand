import { createFileRoute } from '@tanstack/react-router'

import { GlobeDemo } from '~/features/dev'

export const Route = createFileRoute('/dev/globe')({ component: GlobeDemo })
