// What other features may call on contest winners (the admin Contests screen). Server only: the
// `.server` file is reached through `createServerOnlyFn`, as in the rooms feature's `service-api.ts`.
import { createServerOnlyFn } from '@tanstack/react-start'

import { disqualifyMember as disqualify } from './winners.server'

export const disqualifyMember = createServerOnlyFn(disqualify)
