import { tones, type PillTone } from '~/shared/ui/Tile'
import type { ReactNode } from 'react'

// The prototype's `.daynum` (sticker.css:127): a rounded square in sun yellow that leads a row.
// `locked` greys it; `small` is the compact scoreboard size.
export function DayBadge({
  children,
  locked,
  small,
}: {
  children: ReactNode
  locked?: boolean
  small?: boolean
}) {
  const size = small ? 'size-[26px] rounded-lg border-2 text-[13px]' : 'size-10 rounded-xl border-3'
  return (
    <span
      aria-hidden="true"
      className={`flex flex-none items-center justify-center border-ink font-extrabold ${size} ${locked ? 'bg-mist' : 'bg-sun'}`}
    >
      {children}
    </span>
  )
}

// The prototype's `.tag.pill` (sticker.css:129): a pill (lime, or sun by tone) with a 2 px edge.
export function PillTag({ children, tone = 'lime' }: { children: ReactNode; tone?: PillTone }) {
  return (
    <span
      className={`rounded-full border-2 border-ink ${tones[tone]} px-2.5 py-0.5 text-xs font-extrabold`}
    >
      {children}
    </span>
  )
}
