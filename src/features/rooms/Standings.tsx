// The room's final standings (PRD §3.8, §3.12): the rows the prototype puts above the results
// legend, a place and a total a player. `Rooms` hands them to the Results view.
import type { StandingsMessage } from '~/core/rooms-wire'
import { DayBadge } from '~/shared/ui/Badge'

const NTH = ['', '1st', '2nd', '3rd']

/** The title the prototype gives: a win, or your place of the players. */
export function placeTitle(standings: StandingsMessage, you: string | undefined) {
  const mine = standings.rows.find((row) => row.id === you)
  if (!mine) return 'Final standings'
  if (mine.place === 1) return 'You won the room!'
  return `You came ${NTH[mine.place] ?? `${mine.place}th`} of ${standings.rows.length}`
}

export function Standings({
  standings,
  you,
  notice,
}: {
  standings: StandingsMessage
  you: string | undefined
  notice: string
}) {
  return (
    <>
      <ul className="flex flex-col gap-2" data-testid="standings-rows">
        {standings.rows.map((row) => (
          <li
            key={row.id}
            data-you={row.id === you || undefined}
            className={`flex items-center gap-3 rounded-2xl border-3 border-ink px-3.5 py-2 ${row.id === you ? 'bg-lime' : 'bg-paper'}`}
          >
            <DayBadge>{row.place}</DayBadge>
            {/* a long nickname wraps, so "(you)" is never cut off */}
            <span className="min-w-0 flex-1 break-words font-bold leading-tight">
              {row.nickname}
              {row.id === you && ' (you)'}
            </span>
            <b className="min-w-[52px] text-right text-[17px] tabular-nums">
              {row.total.toLocaleString('en-US')}
            </b>
          </li>
        ))}
      </ul>
      {notice && (
        <p role="alert" className="text-sm font-bold text-coral">
          {notice}
        </p>
      )}
    </>
  )
}
