import { tones, type PillTone } from '~/shared/ui/Tile'
import type { ReactNode } from 'react'

export type Grade = 'good' | 'close' | 'bad'

export const gradeColour: Record<Grade, string> = {
  good: 'bg-lime',
  close: 'bg-sun',
  bad: 'bg-coral',
}

export function Dot({ grade }: { grade: Grade }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block size-6 flex-none rounded-full border-3 border-ink ${gradeColour[grade]}`}
    />
  )
}

type Props = {
  lead?: ReactNode
  title: string
  sub?: string
  // the player's own row
  you?: boolean
  // the colour of the player's own row
  tone?: PillTone
  // given, the row is a button
  onClick?: () => void
  // what stands at the end of the row
  children?: ReactNode
}

export function Row({ lead, title, sub, you, tone = 'lime', onClick, children }: Props) {
  const look = `flex w-full items-center gap-3 rounded-2xl border-3 border-ink px-3.5 py-2 text-left ${you ? tones[tone] : 'bg-paper'}`
  const inside = (
    <>
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-bold leading-tight">{title}</span>
        {sub && <span className="truncate text-xs">{sub}</span>}
      </span>
      {children}
    </>
  )
  return onClick ? (
    <button
      type="button"
      className={`${look} active:translate-x-0.5 active:translate-y-0.5`}
      onClick={onClick}
    >
      {inside}
    </button>
  ) : (
    <div className={look}>{inside}</div>
  )
}
