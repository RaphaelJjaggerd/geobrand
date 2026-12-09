import { createFileRoute } from '@tanstack/react-router'

import { adminEntry, EntryEditor } from '~/features/admin'

// `/admin/entry/new` makes an entry; a number edits one
export const Route = createFileRoute('/admin/_panel/entry/$id')({
  loader: ({ params }) =>
    adminEntry({ data: params.id === 'new' ? {} : { id: Number(params.id) } }),
  component: EntryEditor,
})
