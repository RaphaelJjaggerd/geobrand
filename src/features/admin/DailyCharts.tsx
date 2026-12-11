// The Overview's 30 day charts (PRD §3.9): one small column chart per measure, all
// pointing at the same day, and the same numbers as a table.
import { useState, type KeyboardEvent } from 'react'

import type { overviewActions } from './overview.server'

type Day = Awaited<ReturnType<typeof overviewActions.overview>>['days'][number]

const number = new Intl.NumberFormat('en-US')
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const count = (n: number) => number.format(n)

const measures: {
  name: string
  key: Exclude<keyof Day, 'date'>
  format: (n: number) => string
  /** The top of the scale, where it is not the highest day. */
  top?: number
}[] = [
  { name: 'Players', key: 'players', format: count },
  { name: 'Plays', key: 'plays', format: count },
  { name: 'Finish rate', key: 'finishRate', format: (n) => `${n}%`, top: 100 },
  { name: 'Average score', key: 'averageScore', format: count },
  { name: 'Sign-ups', key: 'signups', format: count },
  { name: 'Plus buys', key: 'plusBuys', format: count },
  { name: 'Revenue', key: 'revenueCents', format: (n) => money.format(n / 100) },
]

const show = (value: number | null, format: (n: number) => string) =>
  value === null ? 'No data' : format(value)

export function DailyCharts({ days }: { days: Day[] }) {
  const last = days.length - 1
  const [picked, setPicked] = useState(last)
  const day = days[picked]!

  function onKeyDown(event: KeyboardEvent) {
    const to = {
      ArrowLeft: Math.max(picked - 1, 0),
      ArrowRight: Math.min(picked + 1, last),
      Home: 0,
      End: last,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setPicked(to)
  }

  if (days.every((d) => d.players === null)) {
    return <p className="mt-1">No daily numbers yet. They are added each night at 03:00 UTC.</p>
  }

  return (
    <>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {measures.map(({ name, key, format, top }) => {
          const highest = Math.max(0, ...days.map((d) => d[key] ?? 0))
          const scale = top ?? highest
          const text = `${day.date}: ${show(day[key], format)}`
          return (
            <figure key={key} className="rounded-xl border-3 border-ink bg-paper p-3">
              <figcaption>
                <h3 className="text-sm font-bold text-faded">{name}</h3>
                <p className="font-extrabold">{text}</p>
              </figcaption>
              <p className="mt-2 text-xs text-faded">
                {top === undefined ? `Highest: ${format(highest)}` : `Scale: 0 to ${format(top)}`}
              </p>
              <div
                role="slider"
                tabIndex={0}
                aria-label={name}
                aria-valuemin={0}
                aria-valuemax={last}
                aria-valuenow={picked}
                aria-valuetext={text}
                onKeyDown={onKeyDown}
                className="flex h-20 gap-0.5 border-b border-faded"
              >
                {days.map((d, i) => (
                  // the whole height of a day's slot answers the pointer, not only its column
                  <div
                    key={d.date}
                    data-testid="day"
                    onPointerEnter={() => setPicked(i)}
                    onPointerDown={() => setPicked(i)}
                    className={`flex flex-1 items-end justify-center ${i === picked ? 'bg-mist' : ''}`}
                  >
                    <div
                      className={`w-full max-w-6 rounded-t ${i === picked ? 'bg-ink' : 'bg-ocean'}`}
                      style={{ height: `${scale ? ((d[key] ?? 0) / scale) * 100 : 0}%` }}
                    />
                  </div>
                ))}
              </div>
              <p className="mt-1 flex justify-between text-xs text-faded">
                <span>{days[0]!.date}</span>
                <span>{days[last]!.date}</span>
              </p>
            </figure>
          )
        })}
      </div>

      <details className="mt-3">
        <summary className="cursor-pointer font-bold">Show as a table</summary>
        <div className="mt-1 overflow-x-auto">
          <table className="text-left whitespace-nowrap tabular-nums">
            <thead>
              <tr>
                {['Day', ...measures.map((m) => m.name)].map((head) => (
                  <th key={head} scope="col" className="pr-6 text-sm text-faded">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <th scope="row" className="pr-6">
                    {d.date}
                  </th>
                  {measures.map(({ key, format }) => (
                    <td key={key} className="pr-6">
                      {show(d[key], format)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
