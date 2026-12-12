// What other features may call on the rooms service side (the admin Rooms screen). Server only:
// the `.server` files are reached through `createServerOnlyFn`, as in `room-route.ts`.
import { createServerOnlyFn } from '@tanstack/react-start'

import { serviceCalls as calls } from './service-calls.server'

export type { LiveRoom, ServiceCalls } from './service-calls.server'

export const serviceCalls = createServerOnlyFn(() => calls())
