// The Play friends view (PRD §3.8, §3.12): start a room, which needs an account, or join one by
// its code, which needs only a nickname. The lobby the player lands in is 7.2b's; until then
// the view says which room they are in.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'

import { ensureGuest, SignInSheet, useAccount } from '~/features/account'
import { Button, IconButton } from '~/shared/ui/Button'
import { CloseIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'

import { createRoom, joinRoom, roomsInfo } from './functions'

// undefined until read, null when rooms are off
type Info = Awaited<ReturnType<typeof roomsInfo>> | undefined

export function Rooms() {
  const [account] = useAccount()
  const navigate = useNavigate()
  const [info, setInfo] = useState<Info>()
  const [code, setCode] = useState('')
  const [nickname, setNickname] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [inRoom, setInRoom] = useState<string | null>(null)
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

  const run = async (make: () => Promise<{ code: string }>) => {
    setBusy(true)
    setError('')
    try {
      setInRoom((await make()).code)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const start = () => {
    if (!account) return setAsking(true)
    if (info)
      void run(() =>
        createRoom({ data: { mode: 'brands', size: info.size, roundSpec: { kind: 'normal' } } }),
      )
  }
  const join = (event: FormEvent) => {
    event.preventDefault()
    void run(() => joinRoom({ data: { code, nickname } }))
  }

  return (
    <div className="h-dvh overflow-y-auto bg-lime">
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight">Play friends</h1>
          <IconButton label="Leave" round onClick={() => void navigate({ to: '/' })}>
            <CloseIcon />
          </IconButton>
        </div>
        {inRoom ? (
          <Panel className="grid gap-1 p-4 text-center" data-testid="in-room">
            <span className="text-sm">You are in room</span>
            <b className="text-[34px] font-extrabold tracking-tight" data-testid="room-code">
              {inRoom}
            </b>
          </Panel>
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
              <Button look="primary" disabled={busy || info === undefined} onClick={start}>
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
