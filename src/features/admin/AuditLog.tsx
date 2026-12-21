// The Audit log screen (PRD §3.9): who changed what, when, before and after.
import { getRouteApi } from '@tanstack/react-router'

import { when } from './when'

const route = getRouteApi('/admin/_panel/audit')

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
                {row.admin ?? 'no admin on record'}, {when(row.createdAt)}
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
