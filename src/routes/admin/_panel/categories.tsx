import { createFileRoute } from '@tanstack/react-router'

import { adminCategories, Categories } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/categories')({
  loader: () => adminCategories(),
  component: Categories,
})
