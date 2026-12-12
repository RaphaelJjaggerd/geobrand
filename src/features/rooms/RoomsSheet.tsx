// The Play friends sheet (PRD §3.8, §3.12): start a room, which needs an account, or join one
// by its code, which needs only a nickname. The lobby the player lands in is 7.2b's; until then
// the sheet says which room they are in.
import { useEffect, useState, type FormEvent } from 'react'

import { ensureGuest } from '~/features/account'
import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

import { createRoom, joinRoom, roomsInfo } from './functions'

type Props = {
  open: boolean
  onClose: () => void
  // null for a guest, undefined until the session is read
  account: { nickname: string } | null | undefined
  // a guest who taps Start a room is asked to sign in
  onNeedAccount: () => void
}

// undefined until read, null when rooms are off
type Info = Awaited<ReturnType<typeof roomsInfo>> | undefined

export function RoomsSheet({ open, onClose, account, onNeedAccount }: Props) {
  const [info, setInfo] = useState<Info>()
  const [code, setCode] = useState('')
  const [nickname, setNickname] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [inRoom, setInRoom] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setInRoom(null)
    setError('')
    setInfo(undefined)
    ensureGuest()
      .then(() => roomsInfo())
      .then(setInfo)
      .catch((failure) => {
        console.error(failure)
        setError('Could not open rooms. Try again.')
      })
  }, [open])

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
    if (!account) return onNeedAccount()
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
    <Sheet open={open} title="Play friends" onClose={onClose}>
      {inRoom ? (
        <div className="grid gap-1 text-center" data-testid="in-room">
          <span className="text-sm">You are in room</span>
          <b className="text-[34px] font-extrabold tracking-tight" data-testid="room-code">
            {inRoom}
          </b>
        </div>
      ) : info === null ? (
        <p className="text-sm">Rooms are not open yet.</p>
      ) : (
        <>
          <section className="grid gap-2">
            <b className="text-lg">Start a room</b>
            <span className="text-sm">
              Everyone pins the same five at the same time. Friends join with a code, no account
              needed.
            </span>
            <Button look="primary" disabled={busy || info === undefined} onClick={start}>
              Start a room
            </Button>
          </section>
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
        </>
      )}
      {error && (
        <p role="alert" className="text-sm font-bold text-coral">
          {error}
        </p>
      )}
    </Sheet>
  )
}
