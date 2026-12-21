// The results of a finished round (PRD §3.4, §3.12): title, total, a row per entry, the share text.
import { useState, type ReactNode } from 'react'

import { roundTag } from '~/core/preview'
import { shareText, title, type Grade } from '~/core/scoring'
import { APP_NAME } from '~/shared/ui/app-name'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Dot, Row } from '~/shared/ui/Row'

import type { playResult } from './functions'

type PlayedResult = Awaited<ReturnType<typeof playResult>>
// a places row is no entry, so it has no entry kind
export type RoundResult = Omit<PlayedResult, 'guesses'> & {
  guesses: (Omit<PlayedResult['guesses'][number], 'kind' | 'fact' | 'factSource'> & {
    kind?: PlayedResult['guesses'][number]['kind']
    // a places row has no fact
    fact?: string | null
    factSource?: string | null
  })[]
}

// said in words as well as colour
const WORD: Record<Grade, string> = { good: 'Region', close: 'Country', bad: 'Missed' }

// the answer the pin was scored against: "city, country"
function answerLine(g: RoundResult['guesses'][number]) {
  if (g.timedOut) return 'Out of time'
  const answer = g.answers[g.matched === 'origin' ? 1 : 0] ?? g.answers[0]
  return answer ? [answer.city, answer.c].filter(Boolean).join(', ') : ''
}

export function Results({
  result,
  onHome,
  onAgain,
  room,
  contests,
}: {
  result: RoundResult
  onHome: () => void
  // set for a practice round: it is tagged "Practice" and offers another one (the prototype's lime button)
  onAgain?: () => void
  // set for a room's game: tagged with the code, titled by place, the standings above the rows,
  // and Play again (the host's) in place of Practice
  room?: { code: string; title: string; standings: ReactNode; again?: () => void }
  // the player's place on each contest board they are on (a daily round only)
  contests?: { partnerName: string; place: number }[]
}) {
  const again = room ? room.again : onAgain
  const text = shareText(
    room ? `${APP_NAME} room` : onAgain ? `${APP_NAME} practice` : APP_NAME,
    result.roundNumber,
    result.total,
    result.guesses.map((g) => g.grade),
  )
  // when the clipboard refuses, the text is left where it can be copied by hand
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const share = () => {
    // `navigator.clipboard` is missing on a page that is not secure
    const write = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'))
    return write.then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    )
  }

  return (
    <div className="min-h-dvh bg-sun">
      <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col gap-4 p-4 pt-[calc(16px+env(safe-area-inset-top))]">
        <Panel className="flex flex-col items-center gap-1 p-5 text-center">
          <p className="text-sm font-bold">
            {APP_NAME}
            {roundTag(result.roundNumber)}
            {room ? ` · Room ${room.code}` : onAgain && ' · Practice'}
          </p>
          <h1 data-testid="results-title" className="text-[34px] font-extrabold leading-tight">
            {room ? room.title : title(result.total)}
          </h1>
          <output data-testid="results-total" className="text-5xl font-extrabold tabular-nums">
            {result.total.toLocaleString('en-US')}
            <span className="text-xl"> / 5,000</span>
          </output>
          {/* said only when there is somebody to compare with */}
          {!room && result.betterThan !== null && (
            <p data-testid="results-better" className="text-sm font-bold">
              Better than {result.betterThan}% of players.
            </p>
          )}
          {contests?.map((c) => (
            <p key={c.partnerName} data-testid="results-contest" className="text-sm font-bold">
              {c.partnerName} challenge: place {c.place}
            </p>
          ))}
        </Panel>

        {room?.standings}

        <p className="flex items-center justify-center gap-2 text-[13px]">
          {(['good', 'close', 'bad'] as const).map((g) => (
            <span key={g} className="flex items-center gap-1.5">
              <Dot grade={g} />
              {WORD[g]}
            </span>
          ))}
        </p>

        <ol className="flex flex-col gap-2" aria-label="Your answers">
          {result.guesses.map((g) => (
            <li key={g.idx}>
              <Row
                lead={<Dot grade={g.grade} />}
                title={g.name}
                sub={`${answerLine(g)}${g.hinted ? ' · hint' : ''}`}
              >
                <span className="text-xs font-bold">{WORD[g.grade]}</span>
                <b className="tabular-nums">{g.points.toLocaleString('en-US')}</b>
              </Row>
              {g.fact && (
                <p data-testid="fact" className="mt-1 px-3 text-[13px]">
                  <b>Did you know?</b> {g.fact}
                  {g.factSource && (
                    <>
                      {' '}
                      <a
                        href={g.factSource}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="font-bold underline"
                      >
                        Wikipedia
                      </a>
                    </>
                  )}
                </p>
              )}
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
          <Button look="blue" onClick={() => void share()}>
            {copy === 'copied' ? 'Copied!' : 'Share result'}
          </Button>
          {again ? (
            <div className="grid grid-cols-2 gap-2.5">
              <Button look={room ? 'sun' : 'lime'} onClick={again}>
                {room ? 'Play again' : 'Practice'}
              </Button>
              <Button onClick={onHome}>Done</Button>
            </div>
          ) : (
            <Button onClick={onHome}>Done</Button>
          )}
        </div>
      </main>
    </div>
  )
}
