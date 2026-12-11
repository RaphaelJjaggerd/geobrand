// Today's leaderboard (PRD §3.5, D20): the top 50, and the player's own row if it is lower.
import { useEffect, useState } from 'react'

import { localDate } from '~/features/play'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Row } from '~/shared/ui/Row'

import { leaderboard } from './functions'

type Board = Awaited<ReturnType<typeof leaderboard>>

type Props = { guest: boolean; onSignIn: () => void }

export function Leaderboard({ guest, onSignIn }: Props) {
  // undefined while loading, null when it did not load
  const [board, setBoard] = useState<Board | null>()

  useEffect(() => {
    leaderboard({ data: { date: localDate() } })
      .then(setBoard)
      .catch((error) => {
        console.error(error)
        setBoard(null)
      })
  }, [])

  if (board === undefined) return null

  // the caller's row follows the top ones when it is not among them
  const rows = board && [
    ...board.top,
    ...(board.own && !board.top.some((row) => row.you) ? [board.own] : []),
  ]

  return (
    <>
      <h2 className="mt-1.5 text-xl font-extrabold">Today's leaderboard</h2>
      {!rows ? (
        <Panel className="p-4">
          <p role="alert">The leaderboard could not be loaded. Try again in a moment.</p>
        </Panel>
      ) : rows.length ? (
        <ol aria-label="Today's leaderboard" className="flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.rank}>
              <Row
                lead={<b className="min-w-7 text-center tabular-nums">{row.rank}</b>}
                title={row.nickname}
                you={row.you}
              >
                {/* outside the title, which a long name cuts off */}
                {row.you && <span className="text-sm font-bold">(you)</span>}
                <b className="tabular-nums">{row.total.toLocaleString('en-US')}</b>
              </Row>
            </li>
          ))}
        </ol>
      ) : (
        <Panel className="p-4">
          <p>Nobody is on today's board yet.</p>
        </Panel>
      )}
      {guest ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <p className="text-sm">Sign in to appear on the leaderboard.</p>
          <Button onClick={onSignIn}>Sign in</Button>
        </div>
      ) : (
        board?.toPlay && <p className="text-sm">Play today's round to get on the board.</p>
      )}
    </>
  )
}
