// A sheet: slides up from the bottom on a phone, sits in the middle on web.
// A modal <dialog> traps the focus and hands it back by itself.
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { IconButton } from './Button'
import { CloseIcon } from './icons'

type Props = {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}

export function Sheet({ open, title, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open) dialog.current?.close()
  }, [open])

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      className="mx-auto mt-auto mb-[calc(10px+env(safe-area-inset-bottom))] max-h-[88dvh] w-[calc(100%-20px)] max-w-none animate-pop overflow-y-auto rounded-[26px] border-3 border-ink bg-paper text-ink shadow-sheet backdrop:bg-ink/55 web:my-auto web:max-w-[460px]"
      // also fires when the parent closed it, which needs no answer
      onClose={() => open && onClose()}
      // the padding is inside, so a click on the dialog itself is a click outside it
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="flex flex-col gap-3.5 p-[18px]">
        <div className="flex items-center justify-between gap-3">
          <h2 id={heading} className="text-[22px] font-extrabold leading-tight tracking-tight">
            {title}
          </h2>
          <IconButton label="Close" round className="shadow-none!" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}
