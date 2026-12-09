import { createFileRoute } from '@tanstack/react-router'

import { adminAuditLog, AuditLog } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/audit')({
  loader: () => adminAuditLog(),
  component: AuditLog,
})
