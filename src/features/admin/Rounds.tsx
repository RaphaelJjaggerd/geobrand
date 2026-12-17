// The Rounds screen (PRD §3.9): the next 60 days, swap, lock and regenerate.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { roundName } from '~/core/preview'
import { Button } from '~/shared/ui/Button'

import { EntryPicker } from './EntryPicker'
import { adminLockRound, adminRegenerateRound, adminSwapEntry } from './functions'

const route = getRouteApi('/admin/_panel/rounds')
// the five places of a day with no round yet: a swap into one makes the round
const PLACES = [null, null, null, null, null]

export function Rounds() {
  const days = route.useLoaderData()
  const router = useRouter()
  // a refused swap is shown at its place, anything else at the top of the page
  const [problem, setProblem] = useState<{ text: string; place?: string } | null>(null)

  // runs a change, then reads the calendar again; a refusal is shown, not thrown
  async function change(run: () => Promise<unknown>, place?: string) {
    setProblem(null)
    try {
      await run()
      await router.invalidate()
    } catch (error) {
      setProblem({ text: error instanceof Error ? error.message : 'The change failed', place })
    }
  }

  return (
    <>
      <h1 className="text-3xl font-extrabold tracking-tight">Rounds</h1>
      <p className="mt-1 text-sm text-faded">
        Today and tomorrow (UTC) are read-only. A swap or lock on an empty day makes its round.
      </p>
      {problem && !problem.place && (
        <p role="alert" className="mt-2 font-bold text-coral">
          {problem.text}
        </p>
      )}
      {/* two columns: the days that are settled (today, tomorrow and locked days) on the left,
          the days still open to change on the right; stacked on a narrow screen */}
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-2">
        {(
          [
            ['Locked in', days.filter((day) => day.readOnly || day.locked)],
            ['Not locked in', days.filter((day) => !day.readOnly && !day.locked)],
          ] as const
        ).map(([title, group]) => (
          <section key={title} aria-label={title}>
            <h2 className="text-lg font-extrabold">
              {title} <span className="text-sm font-bold text-faded">({group.length})</span>
            </h2>
            {group.length === 0 && <p className="mt-2 text-sm text-faded">None</p>}
            <ol className="mt-2 grid gap-3">
              {group.map((day) => (
                <li
                  key={day.date}
                  data-date={day.date}
                  className="rounded-xl border-3 border-ink bg-paper p-3"
                >
                  {/* two equal columns, the same in the header and every place, so they line
                      up: the date over the names, the buttons over the swap inputs */}
                  <div className={`grid gap-x-3 gap-y-1.5 ${day.readOnly ? '' : 'sm:grid-cols-2'}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{day.date}</strong>
                      {day.number !== null && (
                        <span className="text-sm text-faded">{roundName(day.number)}</span>
                      )}
                      {day.locked && <span className="font-bold">Locked</span>}
                      {day.flagged && <span className="font-bold text-coral">Flagged</span>}
                      {day.readOnly && <span className="text-sm text-faded">Read-only</span>}
                    </div>
                    {!day.readOnly && (
                      <div className="flex gap-2">
                        <Button
                          className="h-10 flex-1"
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
                          className="h-10 flex-1"
                          disabled={day.locked}
                          onClick={() =>
                            change(() => adminRegenerateRound({ data: { date: day.date } }))
                          }
                          aria-label={`Regenerate ${day.date}`}
                        >
                          Regenerate
                        </Button>
                      </div>
                    )}
                  </div>
                  {day.entries.length === 0 && day.readOnly && (
                    <p className="mt-1 text-sm text-faded">No round yet</p>
                  )}
                  {(day.entries.length > 0 || !day.readOnly) && (
                    <ol className="mt-2 grid gap-1.5">
                      {(day.entries.length > 0 ? day.entries : PLACES).map((entry, idx) => (
                        <li
                          key={idx}
                          className={`grid gap-x-3 gap-y-1 text-sm ${day.readOnly ? '' : 'sm:grid-cols-2'}`}
                        >
                          {/* the padding centres the name on its input */}
                          <span className={day.readOnly ? '' : 'sm:pt-2.5'}>
                            {entry
                              ? `#${entry.id} ${entry.name} (tier ${entry.tier}, ${entry.kind}, ${entry.status})`
                              : day.entries.length === 0
                                ? `Place ${idx + 1}: empty`
                                : 'Missing entry'}
                          </span>
                          {!day.readOnly && (
                            <EntryPicker
                              label={`Swap place ${idx + 1} of ${day.date}`}
                              onPick={(entryId) =>
                                change(
                                  () => adminSwapEntry({ data: { date: day.date, idx, entryId } }),
                                  `${day.date} ${idx}`,
                                )
                              }
                            />
                          )}
                          {problem?.place === `${day.date} ${idx}` && (
                            <p role="alert" className="font-bold text-coral sm:col-span-2">
                              {problem.text}
                            </p>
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
          </section>
        ))}
      </div>
    </>
  )
}
