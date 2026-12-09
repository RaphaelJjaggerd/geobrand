// Layout of every /dev/* page: a new page under dev/ is hidden with it.
import { createFileRoute } from '@tanstack/react-router'

import { requireDevPages } from '~/features/dev'

export const Route = createFileRoute('/dev')({ beforeLoad: () => requireDevPages() })
