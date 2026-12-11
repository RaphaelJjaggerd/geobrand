// The dock after a guess: how it did, where it is from, the points, the meter and, when
// there are numbers, how other players did.
import { useEffect, useState } from 'react'

import { gradeColour, type Grade } from '~/shared/ui/Row'

type Props = {
  grade: Grade
  points: number
  text: { status: string; from: string; place: string; region: string; away: string }
  crowd: string | null
}

const COUNT_MS = 700
const marks: Record<Grade, string> = { good: '✓ ', close: '', bad: '✗ ' }

// counts up from 0; at once under reduced motion
function useCountUp(to: number) {
  const [value, setValue] = useState(0)
  useEffect(() => {
    const ms = window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : COUNT_MS
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const t = ms ? Math.min(1, Math.max(0, (now - start) / ms)) : 1
      setValue(Math.round(to * (1 - Math.pow(1 - t, 3))))
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [to])
  return value
}

export function RevealCard({ grade, points, text, crowd }: Props) {
  const shown = useCountUp(points)
  return (
    <div className="flex animate-pop flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span role="status" data-testid="status" className="mb-1 text-[15px] font-extrabold">
            <span aria-hidden="true">{marks[grade]}</span>
            {text.status}
          </span>
          <span className="text-[13px]">{text.from}</span>
          <b className="text-2xl font-extrabold leading-tight tracking-tight">{text.place}</b>
          <span data-testid="region">{text.region}</span>
        </div>
        <div className="flex flex-none flex-col items-end text-right">
          <output
            data-testid="points"
            className={`mb-1.5 inline-block rotate-3 rounded-2xl border-3 border-ink px-3 py-1 text-[34px] font-extrabold leading-none tabular-nums shadow-small ${gradeColour[grade]}`}
          >
            +{shown.toLocaleString('en-US')}
          </output>
          <span className="text-[13px]">{text.away}</span>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="h-3.5 overflow-hidden rounded-full border-3 border-ink bg-mist"
      >
        <i
          className="block h-full border-r-3 border-ink bg-pink"
          style={{ width: `${shown / 10}%` }}
        />
      </div>
      {crowd && (
        <p data-testid="crowd" className="text-[13px]">
          {crowd}
        </p>
      )}
    </div>
  )
}
