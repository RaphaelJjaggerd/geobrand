// The Audit log screen (PRD §3.9): who changed what, when, before and after.
import { getRouteApi } from '@tanstack/react-router'

const route = getRouteApi('/admin/_panel/audit')

// "9 Dec 2026, 13:24 UTC": one zone for every reader of the log
const when = (iso: string) =>
  `${new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  })} UTC`

export function AuditLog() {
  const rows = route.useLoaderData()

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Audit log</h1>
      {rows.length === 0 ? (
        <p className="mt-2">No changes yet.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {rows.map((row) => (
            <li key={row.id} className="rounded-xl border-3 border-ink bg-paper p-3">
              <p className="font-bold">
                {row.action} <span className="font-normal">on {row.target}</span>
              </p>
              <p className="text-sm text-faded">
                {row.admin ?? 'a deleted admin'}, {when(row.createdAt)}
              </p>
              <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                <pre className="overflow-x-auto rounded-lg bg-mist p-2">
                  Before: {JSON.stringify(row.before, null, 1)}
                </pre>
                <pre className="overflow-x-auto rounded-lg bg-mist p-2">
                  After: {JSON.stringify(row.after, null, 1)}
                </pre>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
