import { createFileRoute, redirect } from '@tanstack/react-router'

import { adminEntry, EntryEditor } from '~/features/admin'

// `/admin/entry/new` makes an entry; a number edits one; anything else goes back to the list
export const Route = createFileRoute('/admin/_panel/entry/$id')({
  loader: ({ params }) => {
    if (params.id === 'new') return adminEntry({ data: {} })
    if (!/^[1-9]\d{0,9}$/.test(params.id))
      throw redirect({ to: '/admin/entries', search: { page: 1 } })
    return adminEntry({ data: { id: Number(params.id) } })
  },
  component: EntryEditor,
})
