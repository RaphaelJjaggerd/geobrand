// The Review queue screen (PRD §3.9): entries to look at, with their open reports.
import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminFixEntry, adminRejectReport } from './functions'

const route = getRouteApi('/admin/_panel/review')

export function ReviewQueue() {
  const queue = route.useLoaderData()
  const router = useRouter()
  const [problem, setProblem] = useState('')

  // runs a change, then reads the queue again; a refusal is shown, not thrown
  async function change(run: () => Promise<unknown>) {
    setProblem('')
    try {
      await run()
      await router.invalidate()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Review queue</h1>
      <p className="mt-1 text-sm text-faded">
        Entries in review, with open reports, or not checked for a year. Edit the entry, then press
        Fixed: its open reports close and it goes live.
      </p>
      {problem && (
        <p role="alert" className="mt-2 font-bold text-coral">
          {problem}
        </p>
      )}
      {queue.length === 0 ? (
        <p className="mt-4">Nothing to review.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {queue.map((entry) => (
            <li
              key={entry.id}
              data-entry={entry.id}
              className="rounded-xl border-3 border-ink bg-paper p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong>
                  #{entry.id} {entry.name}
                </strong>
                <span className="text-sm text-faded">
                  {entry.kind}, {entry.city}, {entry.country}, {entry.year}, {entry.status}
                </span>
                {entry.stale && (
                  <span className="text-sm font-bold">Last checked {entry.checkedAt}</span>
                )}
                <span className="ml-auto flex gap-2">
                  <Link
                    to="/admin/entry/$id"
                    params={{ id: String(entry.id) }}
                    className="inline-flex h-10 items-center font-bold underline"
                  >
                    Edit
                  </Link>
                  <Button
                    className="h-10"
                    onClick={() => change(() => adminFixEntry({ data: { id: entry.id } }))}
                    aria-label={`Fixed: entry ${entry.id}`}
                  >
                    Fixed
                  </Button>
                </span>
              </div>
              {entry.reports.length === 0 && (
                <p className="mt-1 text-sm text-faded">No open reports.</p>
              )}
              <ul className="mt-2 grid gap-1">
                {entry.reports.map((report) => (
                  <li key={report.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span>
                      Report #{report.id}: {report.reason}
                      {report.note ? `, "${report.note}"` : ''}
                    </span>
                    <Button
                      className="h-10"
                      onClick={() =>
                        change(() => adminRejectReport({ data: { reportId: report.id } }))
                      }
                      aria-label={`Reject report ${report.id}`}
                    >
                      Reject
                    </Button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-faded">
                Factcheck: {entry.factcheck ?? 'not run yet'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
