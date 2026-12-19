// The Play friends view (PRD §3.8, §3.12): start a room, which needs an account, or join one by
// its code, which needs only a nickname. Once in a room the view is its lobby.
import { getRouteApi } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'

import { PREVIEW_NEEDS_ACCOUNT } from '~/core/preview'
import { ensureGuest, SignInSheet, useAccount } from '~/features/account'
import { Results } from '~/features/play'
import { Button, IconButton } from '~/shared/ui/Button'
import { CloseIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'

import { Lobby, seatCounts, useRoom, type Joined } from './Lobby'
import { RoomPlay } from './RoomPlay'
import { placeTitle, Standings } from './Standings'
import type { RoundSpec } from './inputs'
import { createRoom, joinRoom, roomsInfo } from './functions'

const route = getRouteApi('/rooms')

// undefined until read, null when rooms are off
type Info = Awaited<ReturnType<typeof roomsInfo>> | undefined

export function Rooms() {
  const [account] = useAccount()
  const navigate = route.useNavigate()
  const { join: invited } = route.useSearch()
  const [info, setInfo] = useState<Info>()
  const [code, setCode] = useState(invited ?? '')
  const [nickname, setNickname] = useState('')
  const [size, setSize] = useState<number | null>(null)
  const [kind, setKind] = useState<RoundSpec['kind']>('normal')
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [joined, setJoined] = useState<Joined | null>(null)
  const room = useRoom(joined)
  // a guest who taps Start a room is asked to sign in
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    ensureGuest()
      .then(() => roomsInfo())
      .then(setInfo)
      .catch((failure) => {
        console.error(failure)
        setError('Could not open rooms. Try again.')
      })
  }, [])

  // a signed-in player's nickname is where the field starts
  useEffect(() => {
    if (account) setNickname((typed) => typed || account.nickname)
  }, [account])

  const run = async (make: () => Promise<Joined>) => {
    setBusy(true)
    setError('')
    try {
      setJoined(await make())
    } catch (failure) {
      // the preview shuts a guest out: the landing page asks them to sign up
      if (failure instanceof Error && failure.message === PREVIEW_NEEDS_ACCOUNT)
        return void navigate({ to: '/', search: {} })
      setError(failure instanceof Error ? failure.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const start = () => {
    if (!account) return setAsking(true)
    if (!info) return
    const roundSpec =
      kind === 'category'
        ? { kind, slug: pick }
        : kind === 'label'
          ? { kind, label: pick }
          : kind === 'daily'
            ? { kind, date: pick }
            : kind === 'places'
              ? { kind }
              : { kind: 'normal' as const }
    const mode = kind === 'places' ? 'places' : 'brands'
    void run(() => createRoom({ data: { mode, size: size ?? info.size, roundSpec } }))
  }
  const join = (event: FormEvent) => {
    event.preventDefault()
    void run(() => joinRoom({ data: { code, nickname } }))
  }

  const leave = () => {
    room.leave()
    void navigate({ to: '/' })
  }

  // a game is on: the play screen takes the whole window
  if (joined && room.entry) return <RoomPlay room={room} onLeave={leave} />

  // it is over: the results screen, with the standings above your own five
  if (joined && room.standings) {
    const { host } = seatCounts(room.state)
    const you = room.state?.you
    return (
      <Results
        result={{
          roundNumber: null,
          total: room.standings.rows.find((row) => row.id === you)?.total ?? 0,
          finished: true,
          betterThan: null,
          guesses: room.own,
        }}
        onHome={room.closeStandings}
        room={{
          code: joined.code,
          title: placeTitle(room.standings, you),
          standings: <Standings standings={room.standings} you={you} notice={room.notice} />,
          again: host ? () => room.send({ type: 'start' }) : undefined,
        }}
      />
    )
  }

  return (
    <div data-testid="rooms-page" className="h-dvh overflow-y-auto bg-sun">
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight">Play friends</h1>
          <IconButton label="Leave" round onClick={leave}>
            <CloseIcon />
          </IconButton>
        </div>
        {joined ? (
          <Lobby
            joined={joined}
            state={room.state}
            gone={room.gone}
            notice={room.notice}
            onStart={() => room.send({ type: 'start' })}
          />
        ) : info === null ? (
          <Panel className="p-4">Rooms are not open yet.</Panel>
        ) : (
          <>
            <Panel className="grid gap-2 p-4">
              <b className="text-lg">Start a room</b>
              <span className="text-sm">
                Everyone pins the same five at the same time. Friends join with a code, no account
                needed.
              </span>
              {info && (
                <>
                  <label className="grid gap-1 text-sm font-bold">
                    Players{!info.plus && ' (more with Plus)'}
                    <select
                      value={size ?? info.size}
                      disabled={!info.plus}
                      onChange={(event) => setSize(Number(event.target.value))}
                      className="h-12 rounded-xl border-3 border-ink bg-white px-3 text-base font-normal"
                    >
                      {Array.from({ length: info.size - 1 }, (_, i) => i + 2).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm font-bold">
                    Round{!info.plus && ' (your choice with Plus)'}
                    <select
                      value={kind}
                      disabled={!info.plus}
                      onChange={(event) => {
                        setKind(event.target.value as typeof kind)
                        setPick('')
                      }}
                      className="h-12 rounded-xl border-3 border-ink bg-white px-3 text-base font-normal"
                    >
                      <option value="normal">Today's mix</option>
                      <option value="category">A category</option>
                      <option value="label">One label</option>
                      <option value="places">Places</option>
                      <option value="daily">A past daily round</option>
                    </select>
                  </label>
                  {kind === 'category' && (
                    <select
                      aria-label="Category"
                      value={pick}
                      onChange={(event) => setPick(event.target.value)}
                      className="h-12 rounded-xl border-3 border-ink bg-white px-3 text-base"
                    >
                      <option value="">Choose a category</option>
                      {info.categories.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {kind === 'label' && (
                    <select
                      aria-label="Label"
                      value={pick}
                      onChange={(event) => setPick(event.target.value)}
                      className="h-12 rounded-xl border-3 border-ink bg-white px-3 text-base"
                    >
                      <option value="">Choose a label</option>
                      {info.labels.map((label) => (
                        <option key={label} value={label}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                  {kind === 'daily' && (
                    <input
                      type="date"
                      aria-label="Day"
                      value={pick}
                      onChange={(event) => setPick(event.target.value)}
                      className="h-12 rounded-xl border-3 border-ink px-3 text-base"
                    />
                  )}
                </>
              )}
              <Button
                look="sunBig"
                disabled={
                  busy || info === undefined || (kind !== 'normal' && kind !== 'places' && !pick)
                }
                onClick={start}
              >
                Start a room
              </Button>
            </Panel>
            <Panel className="p-4">
              <form className="grid gap-2" onSubmit={join}>
                <b className="text-lg">Join a room</b>
                <label className="grid gap-1 text-sm font-bold">
                  Room code
                  <input
                    required
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="LIME-42"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={20}
                    className="h-12 rounded-xl border-3 border-ink px-3 text-base font-normal uppercase"
                  />
                </label>
                <label className="grid gap-1 text-sm font-bold">
                  Your nickname
                  <input
                    required
                    value={nickname}
                    onChange={(event) => setNickname(event.target.value)}
                    autoComplete="off"
                    maxLength={30}
                    className="h-12 rounded-xl border-3 border-ink px-3 text-base font-normal"
                  />
                </label>
                <Button look="sun" type="submit" disabled={busy || info === undefined}>
                  Join
                </Button>
              </form>
            </Panel>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm font-bold text-coral">
            {error}
          </p>
        )}
      </div>
      {/* a tap made before the session is read waits for it: only a guest is asked */}
      <SignInSheet
        reason={account === null && asking ? 'room' : null}
        onClose={() => setAsking(false)}
      />
    </div>
  )
}
