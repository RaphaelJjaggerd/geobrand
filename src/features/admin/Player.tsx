// One player (PRD §3.9): their plays and reports, and ban, unban and delete.
import { getRouteApi, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { roundName } from '~/core/preview'
import { Button } from '~/shared/ui/Button'

import { adminDeletePlayer, adminGrantPlus, adminRevokePlus, adminSetPlayerBan } from './functions'
import { BAN_REASON_MAX, type PlusGrant } from './inputs'

const route = getRouteApi('/admin/_panel/player/$id')

export function Player() {
  const player = route.useLoaderData()
  const router = useRouter()
  const navigate = route.useNavigate()
  const [problem, setProblem] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [reason, setReason] = useState('')

  // runs a change; a refusal is shown, not thrown
  async function change(run: () => Promise<unknown>) {
    setProblem('')
    try {
      await run()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The change failed')
    }
  }

  const setBan = (banned: boolean) =>
    change(async () => {
      await adminSetPlayerBan({ data: { id: player.id, banned, reason } })
      setReason('')
      await router.invalidate()
    })

  const grant = (kind: PlusGrant['kind']) =>
    change(async () => {
      await adminGrantPlus({ data: { userId: player.id, kind } })
      await router.invalidate()
    })

  const revoke = (id: number) =>
    change(async () => {
      await adminRevokePlus({ data: { id } })
      await router.invalidate()
    })

  return (
    <>
      <Link to="/admin/players" search={{ page: 1 }} className="font-bold underline">
        All players
      </Link>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight break-all">{player.email}</h1>
      <p className="mt-1 text-sm text-faded">
        {player.nickname ?? 'No nickname'}, joined {player.joinedAt.slice(0, 10)}
      </p>
      {player.banned && (
        <p className="mt-2 font-bold text-coral">
          Banned{player.banReason ? `: ${player.banReason}` : ''}
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-2 font-bold text-coral">
          {problem}
        </p>
      )}
      {!player.admin && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!player.banned && (
            <input
              aria-label="Reason for the ban (only you see it)"
              placeholder="Reason, only you see it"
              maxLength={BAN_REASON_MAX}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="h-10 min-w-0 basis-full rounded-xl border-2 border-ink bg-white px-3 text-sm sm:basis-0 sm:flex-1"
            />
          )}
          <Button className="h-10" onClick={() => setBan(!player.banned)}>
            {player.banned ? 'Unban' : 'Ban'}
          </Button>
          {deleting ? (
            <>
              <span className="text-sm">This cannot be undone.</span>
              <Button
                className="h-10"
                onClick={() =>
                  change(async () => {
                    await adminDeletePlayer({ data: { id: player.id } })
                    await navigate({ to: '/admin/players', search: { page: 1 } })
                  })
                }
              >
                Delete for good
              </Button>
              <Button className="h-10" onClick={() => setDeleting(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button className="h-10" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )}
        </div>
      )}

      <h2 className="mt-6 text-xl font-extrabold">Plus</h2>
      {player.plus.length === 0 ? (
        <p className="mt-1">No Plus.</p>
      ) : (
        <ul className="mt-2 grid gap-1 text-sm">
          {player.plus.map((plus) => (
            <li key={plus.id} className="flex flex-wrap items-center gap-2">
              <span>
                {plus.kind} by {plus.provider},{' '}
                {plus.activeUntil ? `until ${plus.activeUntil.slice(0, 10)}` : 'for life'}
                {plus.active ? '' : ' (ended)'}
              </span>
              {plus.provider === 'admin' && plus.active && (
                <Button className="h-8" onClick={() => revoke(plus.id)}>
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">Give Plus</span>
        <Button className="h-10" onClick={() => grant('monthly')}>
          A month
        </Button>
        <Button className="h-10" onClick={() => grant('yearly')}>
          A year
        </Button>
        <Button className="h-10" onClick={() => grant('lifetime')}>
          For life
        </Button>
      </div>

      <h2 className="mt-6 text-xl font-extrabold">Plays</h2>
      {player.plays.length === 0 ? (
        <p className="mt-1">No plays yet.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-faded">
            {player.plays.length < player.playCount
              ? `The latest ${player.plays.length} of ${player.playCount}.`
              : `${player.playCount} in all.`}
          </p>
          <ul className="mt-2 grid gap-1 text-sm">
            {player.plays.map((play) => (
              <li key={play.id}>
                {play.date}: {play.mode}
                {play.roundNumber === null
                  ? ''
                  : `, ${roundName(play.roundNumber).replace('Round', 'round')}`}
                , {play.total} points{play.finished ? '' : ', not finished'}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="mt-6 text-xl font-extrabold">Reports</h2>
      {player.reports.length === 0 ? (
        <p className="mt-1">No reports.</p>
      ) : (
        <ul className="mt-2 grid gap-1 text-sm">
          {player.reports.map((report) => (
            <li key={report.id}>
              {report.createdAt.slice(0, 10)}:{' '}
              <Link
                to="/admin/entry/$id"
                params={{ id: String(report.entryId) }}
                className="font-bold underline"
              >
                {report.entry}
              </Link>
              , {report.reason}
              {report.note ? `, "${report.note}"` : ''} ({report.status})
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
