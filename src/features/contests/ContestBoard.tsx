// One contest day's board as the kit's rows, the same look as Today's leaderboard.
import { Row } from '~/shared/ui/Row'

type Rows = {
  top: { rank: number; nickname: string; total: number; you: boolean }[]
  own: { rank: number; nickname: string; total: number; you: boolean } | null
}

export function ContestBoard({ board }: { board: Rows }) {
  return (
    <ol aria-label="Challenge board" className="flex flex-col gap-2">
      {[...board.top, ...(board.own ? [board.own] : [])].map((r) => (
        <li key={r.rank}>
          <Row
            lead={<b className="min-w-7 text-center tabular-nums">{r.rank}</b>}
            title={r.nickname}
            you={r.you}
          >
            {/* outside the title, which a long name cuts off */}
            {r.you && <span className="text-sm font-bold">(you)</span>}
            <b className="tabular-nums">{r.total.toLocaleString('en-US')}</b>
          </Row>
        </li>
      ))}
    </ol>
  )
}
