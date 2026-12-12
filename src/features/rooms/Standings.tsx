// The final standings of a room's game (PRD §3.8, §3.12): the prototype's room results, a title
// for your place, one row a player, and Play again.
import type { LobbyMessage, StandingsMessage } from '~/core/rooms-wire'
import { DayBadge, PillTag } from '~/shared/ui/Badge'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Row } from '~/shared/ui/Row'

const NTH = ['', '1st', '2nd', '3rd']

/** The title the prototype gives: a win, or your place of the players. */
function title(standings: StandingsMessage, you: string | undefined) {
  const mine = standings.rows.find((row) => row.id === you)
  if (!mine) return 'Final standings'
  if (mine.place === 1) return 'You won the room!'
  return `You came ${NTH[mine.place] ?? `${mine.place}th`} of ${standings.rows.length}`
}

export function Standings({
  standings,
  state,
  notice,
  onAgain,
  onLobby,
}: {
  standings: StandingsMessage
  state: LobbyMessage | null
  notice: string
  onAgain: () => void
  onLobby: () => void
}) {
  const you = state?.you
  const host = state?.players.find((p) => p.id === you)?.host === true
  const connected = state?.players.filter((p) => p.connected).length ?? 0
  return (
    <>
      <Panel className="grid justify-items-center gap-1 p-4 text-center" data-testid="standings">
        <span className="text-sm">Room {state?.code}</span>
        <h2 className="text-2xl font-extrabold tracking-tight" data-testid="standings-title">
          {title(standings, you)}
        </h2>
      </Panel>
      <ul className="flex flex-col gap-2" data-testid="standings-rows">
        {standings.rows.map((row) => (
          <li key={row.id}>
            <Row
              you={row.id === you}
              title={`${row.nickname}${row.id === you ? ' (you)' : ''}`}
              lead={<DayBadge>{row.place}</DayBadge>}
            >
              <PillTag>{row.total.toLocaleString('en-US')}</PillTag>
            </Row>
          </li>
        ))}
      </ul>
      {host ? (
        <Button look="primary" disabled={connected < 2} onClick={onAgain}>
          Play again
        </Button>
      ) : (
        <p className="text-sm font-bold">The host can play again.</p>
      )}
      <Button onClick={onLobby}>Back to the lobby</Button>
      {notice && (
        <p role="alert" className="text-sm font-bold text-coral">
          {notice}
        </p>
      )}
    </>
  )
}
