// The last rounds as bars, as tall as the score out of 5,000. The number sits on each bar
// and is text, so it does not rely on colour or sight.
import { roundName } from '~/core/preview'
import { Panel } from '~/shared/ui/Panel'

type Props = { rounds: { roundNumber: number; total: number }[] }

export function LastRounds({ rounds }: Props) {
  return (
    <Panel>
      <ol aria-label="Your last rounds" className="flex h-[170px] gap-2 p-3.5">
        {rounds.map(({ roundNumber, total }, i) => (
          <li key={roundNumber} className="flex h-full flex-1 flex-col items-center gap-1">
            <span className="text-[11px] font-extrabold tabular-nums">
              <span className="sr-only">{roundName(roundNumber)}: </span>
              {total.toLocaleString('en-US')}
            </span>
            {/* the room under the number, so a full bar does not push it out */}
            <span aria-hidden="true" className="flex w-full flex-1 items-end justify-center">
              <span
                data-testid="bar"
                className={`w-full max-w-[34px] rounded-t-lg border-3 border-b-0 border-ink ${i === rounds.length - 1 ? 'bg-pink' : 'bg-ocean'}`}
                style={{ height: `${Math.max(4, total / 50)}%` }}
              />
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  )
}
