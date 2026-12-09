// One short message. A popover, so that it lies above an open sheet too.
// How long it stays is the caller's job.
import { useEffect, useRef } from 'react'

export function Toast({ message }: { message: string | null }) {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    if (!message || !el?.showPopover) return
    // shown anew, so that it comes above a sheet opened since the last message
    if (el.matches(':popover-open')) el.hidePopover()
    el.showPopover()
  }, [message])

  // the live region stays in the page, so that a new message is read out
  return (
    <div role="status">
      {message && (
        <div
          ref={box}
          popover="manual"
          className="inset-auto bottom-24 left-1/2 w-max max-w-[min(88vw,420px)] -translate-x-1/2 whitespace-pre-line rounded-[14px] bg-ink px-3.5 py-2.5 text-center text-sm font-bold text-paper"
        >
          {message}
        </div>
      )}
    </div>
  )
}
