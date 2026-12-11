import { Dot } from '~/shared/ui/Row'
import { Sheet } from '~/shared/ui/Sheet'

import { Credits } from './Credits'

const grades = [
  { grade: 'good', name: 'Right region:', points: '1,000 points.' },
  { grade: 'close', name: 'Right country:', points: '100 to 990, more the closer you are.' },
  { grade: 'bad', name: 'Wrong country:', points: 'nothing.' },
] as const

export function HelpSheet({
  open,
  onClose,
  logoDev,
  timerSeconds,
}: {
  open: boolean
  onClose: () => void
  logoDev?: boolean
  /** Left out of the text until it is known. */
  timerSeconds?: number
}) {
  return (
    <Sheet open={open} title="How to play" onClose={onClose}>
      <p>
        You get five brands and athletes, one at a time
        {timerSeconds ? `, ${timerSeconds} seconds each` : ''}.
      </p>
      <p>Drop a pin where each one is from, then lock it in.</p>
      {grades.map(({ grade, name, points }) => (
        <p key={grade} className="flex items-center gap-2">
          <Dot grade={grade} />
          <span>
            <b>{name}</b> {points}
          </span>
        </p>
      ))}
      <p>
        One free hint per round shows the country, but that entry then scores 500 at most. A brand
        that moved has two right answers: where it was founded and where it is now.
      </p>
      <Credits className="text-[13px]" logoDev={logoDev} />
    </Sheet>
  )
}
