// The admin server functions (PRD §3.5, §3.9): who is asking, then admin.server.ts.
// Each one calls the action of the same name in `adminActions`; the refusal test checks it.
import { createServerFn } from '@tanstack/react-start'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import { adminActions } from './admin.server'
import { categoryAdd, categoryOrder, categoryRename, entriesFilter } from './inputs'

export const adminMe = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.me(db(), await caller()),
)

export const adminAuditLog = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.auditLog(db(), await caller()),
)

export const adminEntries = createServerFn({ method: 'GET' })
  .validator(entriesFilter)
  .handler(async ({ data }) => adminActions.entries(db(), await caller(), data))

export const adminCategories = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.categories(db(), await caller()),
)

export const adminAddCategory = createServerFn({ method: 'POST' })
  .validator(categoryAdd)
  .handler(async ({ data }) => adminActions.addCategory(db(), await caller(), data))

export const adminRenameCategory = createServerFn({ method: 'POST' })
  .validator(categoryRename)
  .handler(async ({ data }) => adminActions.renameCategory(db(), await caller(), data))

export const adminOrderCategories = createServerFn({ method: 'POST' })
  .validator(categoryOrder)
  .handler(async ({ data }) => adminActions.orderCategories(db(), await caller(), data))
