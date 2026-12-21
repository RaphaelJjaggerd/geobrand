import { useState } from 'react'

import { Button } from '~/shared/ui/Button'

import { adminRequestFactcheck, adminRequestFacts } from './functions'

const MODES = {
  factcheck: {
    request: adminRequestFactcheck,
    all: 'Run factcheck on all',
    one: 'Run factcheck on this entry',
    queued: 'Queued: see the Review queue.',
  },
  facts: {
    request: adminRequestFacts,
    all: 'Fill missing facts from Wikipedia',
    one: 'Fill the fact from Wikipedia',
    queued: 'Queued: facts appear in Entries.',
  },
}

/**
 * Queues the factcheck job, or the fill of missing facts, for one entry, or for every entry
 * when no id is given; factcheck differences arrive in the Review queue.
 */
export function FactcheckButton({ id, facts }: { id?: number; facts?: boolean }) {
  const [state, setState] = useState<'idle' | 'sending' | 'queued' | 'failed'>('idle')
  const mode = MODES[facts ? 'facts' : 'factcheck']
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        className="h-10"
        disabled={state === 'sending'}
        onClick={async () => {
          setState('sending')
          try {
            await mode.request({ data: id === undefined ? {} : { ids: [id] } })
            setState('queued')
          } catch {
            setState('failed')
          }
        }}
      >
        {id === undefined ? mode.all : mode.one}
      </Button>
      {state === 'queued' && (
        <span role="status" className="text-sm font-bold">
          {mode.queued}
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
