// The Report this answer sheet (PRD §3.12): a reason, an optional note, one send.
import { useState } from 'react'

import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

import { reportAnswer } from './functions'
import { ALREADY_REPORTED, REPORT_LIMIT } from './inputs'
import type { REPORT_REASONS } from './reasons'

type Reason = (typeof REPORT_REASONS)[number]

const reasons: { value: Reason; text: string }[] = [
  { value: 'country', text: 'Wrong country' },
  { value: 'region', text: 'Wrong region or city' },
  { value: 'founded', text: 'Founded elsewhere' },
  { value: 'other', text: 'Something else' },
]

type Props = {
  open: boolean
  entryId: number
  /** Which answer is reported, as the reveal shows it: "Name: Place, Region". */
  who: string
  /** The player's own date, read when the report is sent. */
  date: () => string
  onClose: () => void
  /** The report is in (or was already); the caller uses the button up. */
  onSent: () => void
}

export function ReportSheet({ open, entryId, who, date, onClose, onSent }: Props) {
  const [reason, setReason] = useState<Reason>('country')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const send = () => {
    setSending(true)
    setError('')
    reportAnswer({ data: { entryId, reason, note, date: date() } })
      .then(() => {
        setNote('')
        onSent()
      })
      .catch((failed: unknown) => {
        const message = failed instanceof Error ? failed.message : ''
        // a report already sent is a used-up button too
        if (message === ALREADY_REPORTED) onSent()
        else setError(message === REPORT_LIMIT ? message : 'The report did not send. Try again.')
      })
      .finally(() => setSending(false))
  }

  return (
    <Sheet open={open} title="Report this answer" onClose={onClose}>
      <p className="text-sm">{who}</p>
      <div role="group" aria-label="What is wrong" className="grid grid-cols-2 gap-2">
        {reasons.map((r) => (
          <button
            key={r.value}
            type="button"
            aria-pressed={reason === r.value}
            onClick={() => setReason(r.value)}
            className="min-h-11.5 rounded-[14px] border-3 border-ink bg-paper px-2 py-1.5 text-sm font-bold aria-pressed:bg-ink aria-pressed:text-lime"
          >
            {r.text}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1.5 text-sm" htmlFor="report-note">
        Anything to add? (optional)
        <textarea
          id="report-note"
          rows={2}
          maxLength={300}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="rounded-xl border-3 border-ink bg-paper px-3 py-2 text-base"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm font-bold">
          {error}
        </p>
      )}
      <Button look="primary" disabled={sending} onClick={send}>
        Send report
      </Button>
    </Sheet>
  )
}
