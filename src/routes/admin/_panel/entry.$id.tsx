import { createFileRoute, redirect } from '@tanstack/react-router'

import { adminEntry, EntryEditor } from '~/features/admin'

// `/admin/entry/new` makes an entry; an entry's number edits it; anything else goes back to the list
const toList = () => redirect({ to: '/admin/entries', search: { page: 1 } })
// the largest number the id column holds
const MAX_ID = 2 ** 31 - 1

export const Route = createFileRoute('/admin/_panel/entry/$id')({
  loader: ({ params }) => {
    if (params.id === 'new') return adminEntry({ data: {} })
    if (!/^[1-9]\d*$/.test(params.id) || Number(params.id) > MAX_ID) throw toList()
    return adminEntry({ data: { id: Number(params.id) } }).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'No such entry') throw toList()
      throw error
    })
  },
  component: EntryEditor,
})
