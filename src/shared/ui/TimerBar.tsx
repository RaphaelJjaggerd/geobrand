type Props = {
  // seconds left and in all
  left: number
  total: number
  // nearly out of time
  low?: boolean
}

/** Seconds left at which the bar turns urgent. */
export const LOW_SECONDS = 5

export function TimerBar({ left, total, low }: Props) {
  const share = Math.min(1, Math.max(0, left / total))
  const fill = low ? 'bg-coral' : 'bg-lime'
  return (
    <div role="timer" aria-label="Seconds left" className="flex items-center gap-2.5">
      <div
        aria-hidden="true"
        className="h-3.5 flex-1 overflow-hidden rounded-full border-3 border-ink bg-paper"
      >
        <i
          className={`block h-full border-r-3 border-ink ${fill}`}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <span
        className={`min-w-[38px] rounded-[10px] border-3 border-ink text-center text-[15px] font-extrabold tabular-nums ${low ? 'bg-coral' : 'bg-paper'}`}
      >
        {Math.ceil(Math.max(0, left))}
      </span>
    </div>
  )
}
