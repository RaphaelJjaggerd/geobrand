// The results of a finished round (PRD §3.4, §3.12): title, total, a row per entry, the share text.
import { useState } from 'react'

import { shareText, title } from '~/core/scoring'
import { APP_NAME } from '~/shared/ui/app-name'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Dot, Row } from '~/shared/ui/Row'

import type { playResult } from './functions'

export type RoundResult = Awaited<ReturnType<typeof playResult>>

export function Results({ result, onHome }: { result: RoundResult; onHome: () => void }) {
  const text = shareText(
    APP_NAME,
    result.roundNumber,
    result.total,
    result.guesses.map((g) => g.grade),
  )
  // when the clipboard refuses, the text is left where it can be copied by hand
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const share = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    )

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col gap-4 p-4 pt-[calc(16px+env(safe-area-inset-top))]">
      <Panel className="flex flex-col items-center gap-1 p-5 text-center">
        <p className="text-sm font-bold">
          {APP_NAME} #{result.roundNumber}
        </p>
        <h1 data-testid="results-title" className="text-[34px] font-extrabold leading-tight">
          {title(result.total)}
        </h1>
        <output data-testid="results-total" className="text-5xl font-extrabold tabular-nums">
          {result.total.toLocaleString('en-US')}
          <span className="text-xl"> / 5,000</span>
        </output>
      </Panel>

      <ol className="flex flex-col gap-2" aria-label="Your answers">
        {result.guesses.map((g) => (
          <li key={g.idx}>
            <Row
              lead={<Dot grade={g.grade} />}
              title={g.name}
              sub={g.timedOut ? 'Out of time' : g.answers.map((a) => a.city).join(' or ')}
            >
              <b className="tabular-nums">+{g.points.toLocaleString('en-US')}</b>
            </Row>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-2.5">
        {copy === 'failed' && (
          <textarea
            readOnly
            aria-label="Share text"
            rows={3}
            value={text}
            className="rounded-2xl border-3 border-ink bg-paper p-3 font-mono text-sm"
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
        <Button look="primary" onClick={share}>
          {copy === 'copied' ? 'Copied!' : 'Share your result'}
        </Button>
        <Button look="sun" onClick={onHome}>
          Back to today
        </Button>
      </div>
    </main>
  )
}
