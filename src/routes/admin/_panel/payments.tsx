import { createFileRoute } from '@tanstack/react-router'

import { adminPayments, Payments, paymentsFilter } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/payments')({
  validateSearch: (search) => paymentsFilter.parse(search),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => adminPayments({ data: deps }),
  component: Payments,
})
