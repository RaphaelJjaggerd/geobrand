// The Players screen (PRD §3.9): find an account by email or nickname.
import { getRouteApi, Link } from '@tanstack/react-router'

import { Button } from '~/shared/ui/Button'

const route = getRouteApi('/admin/_panel/players')

export function Players() {
  const { rows, total, page, pageSize } = route.useLoaderData()
  const filter = route.useSearch()
  const navigate = route.useNavigate()
  const pages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Players</h1>
      <p className="mt-1 text-sm text-faded">Accounts, newest first. Guests are not listed.</p>
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          const search = String(new FormData(event.currentTarget).get('search') ?? '')
          void navigate({ search: { search: search || undefined, page: 1 } })
        }}
      >
        <label className="grid grow gap-1 text-sm font-bold">
          Search by email or nickname
          <input
            key={filter.search ?? ''}
            name="search"
            type="search"
            defaultValue={filter.search ?? ''}
            className="h-10 rounded-xl border-3 border-ink bg-paper px-2 font-normal"
          />
        </label>
        <Button look="lime" type="submit" className="h-10">
          Search
        </Button>
      </form>

      <p className="mt-4 text-sm text-faded" role="status">
        {total} {total === 1 ? 'player' : 'players'}
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b-3 border-ink">
              {['Email', 'Nickname', 'Joined', 'Status'].map((h) => (
                <th key={h} className="px-2 py-1">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-ink/30">
                <th scope="row" className="px-2 py-1 font-bold">
                  <Link to="/admin/player/$id" params={{ id: row.id }} className="underline">
                    {row.email}
                  </Link>
                </th>
                <td className="px-2 py-1">{row.nickname}</td>
                <td className="px-2 py-1">{row.joinedAt.slice(0, 10)}</td>
                <td className="px-2 py-1">{row.admin ? 'Admin' : row.banned ? 'Banned' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav aria-label="Pages" className="mt-4 flex items-center gap-3">
        <Button
          disabled={page <= 1}
          className="h-10"
          onClick={() => navigate({ search: { ...filter, page: page - 1 } })}
        >
          Previous
        </Button>
        <span>
          Page {page} of {pages}
        </span>
        <Button
          disabled={page >= pages}
          className="h-10"
          onClick={() => navigate({ search: { ...filter, page: page + 1 } })}
        >
          Next
        </Button>
      </nav>
    </>
  )
}
