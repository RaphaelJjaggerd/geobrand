// The admin server functions (PRD §3.5, §3.9): who is asking, then admin.server.ts.
// Each one calls the action of the same name in `adminActions`; the refusal test checks it.
import { createServerFn } from '@tanstack/react-start'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import { adminActions } from './admin.server'

export const adminMe = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.me(db(), await caller()),
)

export const adminAuditLog = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.auditLog(db(), await caller()),
)
