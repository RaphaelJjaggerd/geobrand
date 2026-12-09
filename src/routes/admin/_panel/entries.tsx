import { createFileRoute } from '@tanstack/react-router'

import { adminEntries, Entries, entriesFilter } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/entries')({
  validateSearch: (search) => entriesFilter.parse(search),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => adminEntries({ data: deps }),
  component: Entries,
})
