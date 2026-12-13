// Picks a live entry by part of its name, for a place on the Rounds calendar.
import { useRef, useState } from 'react'

import { adminEntries } from './functions'

type Found = Awaited<ReturnType<typeof adminEntries>>

export function EntryPicker({ label, onPick }: { label: string; onPick: (id: number) => void }) {
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState<Found | 'failed' | null>(null)
  const latest = useRef(0)

  async function search(text: string) {
    setTyped(text)
    // answers can arrive out of order: only the one for the latest text is shown
    const asked = ++latest.current
    if (!text.trim()) return setFound(null)
    try {
      const result = await adminEntries({ data: { search: text, status: 'live' } })
      if (asked === latest.current) setFound(result)
    } catch {
      if (asked === latest.current) setFound('failed')
    }
  }

  return (
    <div className="w-full min-w-0">
      <input
        type="search"
        value={typed}
        onChange={(event) => void search(event.target.value)}
        placeholder="Swap in: type a name"
        aria-label={label}
        className="h-10 w-full rounded-xl border-3 border-ink bg-paper px-2"
      />
      {found === 'failed' && (
        <p role="alert" className="font-bold text-coral">
          The search failed
        </p>
      )}
      {found && found !== 'failed' && (
        <>
          {found.total === 0 && <p className="mt-1.5 text-faded">No live entry has that name</p>}
          <ul className="max-h-60 overflow-y-auto">
            {found.rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="min-h-10 w-full border-b border-ink/30 px-2 text-left"
                  onClick={() => {
                    void search('')
                    onPick(row.id)
                  }}
                >
                  <strong>{row.name}</strong> (tier {row.tier}, {row.label}, {row.city})
                </button>
              </li>
            ))}
          </ul>
          {found.total > found.rows.length && (
            <p className="text-faded">
              {found.total - found.rows.length} more: type more of the name
            </p>
          )}
        </>
      )}
    </div>
  )
}
