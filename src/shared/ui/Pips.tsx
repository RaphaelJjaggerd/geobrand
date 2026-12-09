import { gradeColour, type Grade } from './Row'

export type Pip = Grade | 'now' | 'todo'

const looks: Record<Pip, string> = {
  todo: 'border-dashed bg-paper',
  now: 'bg-ocean',
  good: gradeColour.good,
  close: gradeColour.close,
  bad: gradeColour.bad,
}

// read out in place of the colour
const names: Record<Pip, string> = {
  todo: 'to play',
  now: 'playing',
  good: 'right region',
  close: 'right country',
  bad: 'missed',
}

export function Pips({ pips }: { pips: Pip[] }) {
  return (
    <ol aria-label="Progress" className="flex gap-1.5">
      {pips.map((pip, i) => (
        <li key={i} className={`size-[22px] rounded-full border-3 border-ink ${looks[pip]}`}>
          <span className="sr-only">
            {i + 1}: {names[pip]}
          </span>
        </li>
      ))}
    </ol>
  )
}
