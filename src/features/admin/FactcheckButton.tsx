import { useState } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminRequestFactcheck } from './functions'

/**
 * Queues the factcheck job for one entry, or for every entry when no id is given; the
 * differences arrive in the Review queue.
 */
export function FactcheckButton({ id }: { id?: number }) {
  const [state, setState] = useState<'idle' | 'sending' | 'queued' | 'failed'>('idle')
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        className="h-10"
        disabled={state === 'sending'}
        onClick={async () => {
          setState('sending')
          try {
            await adminRequestFactcheck({ data: id === undefined ? {} : { ids: [id] } })
            setState('queued')
          } catch {
            setState('failed')
          }
        }}
      >
        {id === undefined ? 'Run factcheck on all' : 'Run factcheck on this entry'}
      </Button>
      {state === 'queued' && (
        <span role="status" className="text-sm font-bold">
          Queued: see the Review queue.
        </span>
      )}
      {state === 'failed' && (
        <span role="alert" className="text-sm font-bold">
          Could not queue it.
        </span>
      )}
    </span>
  )
}
