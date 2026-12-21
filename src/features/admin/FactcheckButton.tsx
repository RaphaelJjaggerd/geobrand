import { useState } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminRequestFactcheck, adminRequestFacts } from './functions'

/**
 * Queues the factcheck job for one entry, or for every entry when no id is given; the
 * differences arrive in the Review queue.
 */
export function FactcheckButton({ id, facts }: { id?: number; facts?: boolean }) {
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
            const data = id === undefined ? {} : { ids: [id] }
            await (facts ? adminRequestFacts({ data }) : adminRequestFactcheck({ data }))
            setState('queued')
          } catch {
            setState('failed')
          }
        }}
      >
        {facts
          ? id === undefined
            ? 'Fill missing facts from Wikipedia'
            : 'Fill the fact from Wikipedia'
          : id === undefined
            ? 'Run factcheck on all'
            : 'Run factcheck on this entry'}
      </Button>
      {state === 'queued' && (
        <span role="status" className="text-sm font-bold">
          {facts ? 'Queued: facts appear in Entries.' : 'Queued: see the Review queue.'}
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
