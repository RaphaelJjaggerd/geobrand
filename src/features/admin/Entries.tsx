// The Entries screen (PRD §3.9): search and filters over every entry. Editing is 3.3.
import { getRouteApi, Link } from '@tanstack/react-router'
import { useId, useState, type ReactNode } from 'react'

import { Button } from '~/shared/ui/Button'

import { EntriesCsv } from './EntriesCsv'
import { adminRequestFactcheck } from './functions'
import type { EntriesFilter } from './inputs'

const route = getRouteApi('/admin/_panel/entries')
/** Queues the factcheck job for every entry; the differences arrive in the Review queue. */
function FactcheckButton() {
  const [state, setState] = useState<'idle' | 'sending' | 'queued' | 'failed'>('idle')
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        className="h-10"
        disabled={state === 'sending'}
        onClick={async () => {
          setState('sending')
          try {
            await adminRequestFactcheck({ data: {} })
            setState('queued')
          } catch {
            setState('failed')
          }
        }}
      >
        Run factcheck on all
      </Button>
      {state === 'queued' && (
        <span className="text-sm font-bold">Queued: see the Review queue.</span>
      )}
      {state === 'failed' && (
        <span role="alert" className="text-sm font-bold">
          Could not queue it.
        </span>
      )}
    </span>
  )
}

const field = 'h-10 rounded-xl border-3 border-ink bg-paper px-2 font-normal'

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string | number | undefined
  onChange: (value: string) => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="grid gap-1 text-sm font-bold">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        className={field}
      >
        <option value="">Any</option>
        {children}
      </select>
    </div>
  )
}

export function Entries() {
  const { rows, total, page, pageSize, choices } = route.useLoaderData()
  const filter = route.useSearch()
  const navigate = route.useNavigate()

  // a changed filter starts again at page 1; an empty one leaves the address
  const show = (change: EntriesFilter) =>
    navigate({
      // from the address as it is now, so two quick changes both count
      search: (current) =>
        Object.fromEntries(
          Object.entries({ ...current, page: 1, ...change }).filter(
            ([, value]) => value !== '' && value !== undefined && value !== false,
          ),
        ) as typeof current,
    })
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const categoryNames = new Map(choices.categories.map((c) => [c.slug, c.name]))

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-extrabold tracking-tight">Entries</h1>
        <span className="flex flex-wrap items-center gap-3">
          <FactcheckButton />
          <Link to="/admin/entry/$id" params={{ id: 'new' }} className="font-bold underline">
            New entry
          </Link>
        </span>
      </div>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault()
          const search = new FormData(event.currentTarget).get('search')
          void show({ search: String(search ?? '') })
        }}
      >
        <label className="grid gap-1 text-sm font-bold">
          Search by name
          <input
            key={filter.search ?? ''}
            name="search"
            type="search"
            defaultValue={filter.search ?? ''}
            className={field}
          />
        </label>
        <Select
          label="Kind"
          value={filter.kind}
          onChange={(kind) => show({ kind: kind as 'brand' })}
        >
          <option value="brand">Brand</option>
          <option value="athlete">Athlete</option>
        </Select>
        <Select
          label="Category"
          value={filter.category}
          onChange={(category) => show({ category })}
        >
          {choices.categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select label="Label" value={filter.label} onChange={(label) => show({ label })}>
          {choices.labels.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </Select>
        <Select label="Tier" value={filter.tier} onChange={(tier) => show({ tier: tier as '1' })}>
          {[1, 2, 3].map((tier) => (
            <option key={tier}>{tier}</option>
          ))}
        </Select>
        <Select label="Country" value={filter.country} onChange={(country) => show({ country })}>
          {choices.countries.map((country) => (
            <option key={country}>{country}</option>
          ))}
        </Select>
        <Select
          label="Status"
          value={filter.status}
          onChange={(status) => show({ status: status as 'live' })}
        >
          <option value="live">Live</option>
          <option value="review">Review</option>
          <option value="hidden">Hidden</option>
        </Select>
        <label className="flex items-center gap-2 self-end pb-2 text-sm font-bold">
          <input
            type="checkbox"
            checked={filter.noLogo ?? false}
            onChange={(event) => show({ noLogo: event.target.checked })}
            className="size-5"
          />
          Brands with no logo
        </label>
        <Button look="lime" type="submit" className="h-10 sm:col-span-2 lg:col-span-1">
          Search
        </Button>
      </form>

      <EntriesCsv />

      <p className="mt-4 text-sm text-faded" role="status">
        {total} {total === 1 ? 'entry' : 'entries'}
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b-3 border-ink">
              {['Name', 'Kind', 'Label', 'Category', 'Tier', 'Place', 'Region', 'Status'].map(
                (h) => (
                  <th key={h} className="px-2 py-1">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-ink/30">
                <th scope="row" className="px-2 py-1 font-bold">
                  <Link to="/admin/entry/$id" params={{ id: String(row.id) }} className="underline">
                    {row.name}
                  </Link>
                </th>
                <td className="px-2 py-1">{row.kind}</td>
                <td className="px-2 py-1">{row.label}</td>
                <td className="px-2 py-1">{categoryNames.get(row.category) ?? row.category}</td>
                <td className="px-2 py-1">{row.tier}</td>
                <td className="px-2 py-1">
                  {row.city}, {row.country}
                </td>
                <td className="px-2 py-1">{row.region}</td>
                <td className="px-2 py-1">{row.status}</td>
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
