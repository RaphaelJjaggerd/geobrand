import { createFileRoute } from '@tanstack/react-router'

import { Overview } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/')({ component: Overview })
