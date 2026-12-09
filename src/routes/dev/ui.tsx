import { createFileRoute } from '@tanstack/react-router'

import { Gallery } from '~/features/dev'

export const Route = createFileRoute('/dev/ui')({ component: Gallery })
