// The Rounds screen (PRD §3.9): the next 60 days, swap, lock and regenerate.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminLockRound, adminRegenerateRound, adminSwapEntry } from './functions'

const route = getRouteApi('/admin/_panel/rounds')
// the five places of a day with no round yet: a swap into one makes the round
const PLACES = [null, null, null, null, null]
const field = 'h-10 w-24 rounded-xl border-3 border-ink bg-paper px-2'

export function Rounds() {
  const days = route.useLoaderData()
  const router = useRouter()
  const [problem, setProblem] = useState('')

  // runs a change, then reads the calendar again; a refusal is shown, not thrown
  async function change(run: () => Promise<unknown>) {
    setProblem('')
    try {
      await run()
      await router.invalidate()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  function swap(date: string, idx: number, event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const entryId = Number(new FormData(event.currentTarget).get('entryId'))
    return change(() => adminSwapEntry({ data: { date, idx, entryId } }))
  }

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Rounds</h1>
      <p className="mt-1 text-sm text-faded">
        Today and tomorrow (UTC) are read-only. A swap or lock on an empty day makes its round.
      </p>
      {problem && (
        <p role="alert" className="mt-2 font-bold text-coral">
          {problem}
        </p>
      )}
      <ol className="mt-4 flex flex-col gap-3">
        {days.map((day) => (
          <li
            key={day.date}
            data-date={day.date}
            className="rounded-xl border-3 border-ink bg-paper p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <strong>{day.date}</strong>
              {day.number !== null && (
                <span className="text-sm text-faded">Round {day.number}</span>
              )}
              {day.locked && <span className="font-bold">Locked</span>}
              {day.flagged && <span className="font-bold text-coral">Flagged</span>}
              {day.readOnly && <span className="text-sm text-faded">Read-only</span>}
              {!day.readOnly && (
                <span className="ml-auto flex gap-2">
                  <Button
                    className="h-10"
                    onClick={() =>
                      change(() =>
                        adminLockRound({ data: { date: day.date, locked: !day.locked } }),
                      )
                    }
                    aria-label={`${day.locked ? 'Unlock' : 'Lock'} ${day.date}`}
                  >
                    {day.locked ? 'Unlock' : 'Lock'}
                  </Button>
                  <Button
                    className="h-10"
                    disabled={day.locked}
                    onClick={() => change(() => adminRegenerateRound({ data: { date: day.date } }))}
                    aria-label={`Regenerate ${day.date}`}
                  >
                    Regenerate
                  </Button>
                </span>
              )}
            </div>
            {day.entries.length === 0 && <p className="mt-1 text-sm text-faded">No round yet</p>}
            {(day.entries.length > 0 || !day.readOnly) && (
              <ol className="mt-2 grid gap-1">
                {(day.entries.length > 0 ? day.entries : PLACES).map((entry, idx) => (
                  <li key={idx} className="flex flex-wrap items-center gap-2 text-sm">
                    <span>
                      {entry
                        ? `#${entry.id} ${entry.name} (tier ${entry.tier}, ${entry.kind}, ${entry.status})`
                        : day.entries.length === 0
                          ? `Place ${idx + 1}: empty`
                          : 'Missing entry'}
                    </span>
                    {!day.readOnly && (
                      <form onSubmit={(event) => swap(day.date, idx, event)} className="flex gap-1">
                        <input
                          name="entryId"
                          type="number"
                          min={1}
                          required
                          placeholder="Entry id"
                          aria-label={`Entry id for place ${idx + 1} of ${day.date}`}
                          className={field}
                        />
                        <Button
                          type="submit"
                          className="h-10"
                          aria-label={`Swap place ${idx + 1} of ${day.date}`}
                        >
                          Swap
                        </Button>
                      </form>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {day.warnings.length > 0 && (
              <ul className="mt-2 text-sm font-bold text-coral">
                {day.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </>
  )
}
