// The Your account sheet (PRD §3.6): who is signed in, the nickname, change password,
// sign out and delete the account.
import { useEffect, useState, type FormEvent } from 'react'

import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

import { Field, NewPasswordField } from './Field'
import { authClient } from './guest'
import { NICKNAME_MAX, nicknameInput } from './nickname'

type Props = {
  open: boolean
  nickname: string
  onRenamed: (nickname: string) => void
  onClose: () => void
}

export function AccountSheet({ open, nickname, onRenamed, onClose }: Props) {
  // an account made by Google or a sign-in link has no password to change
  const [hasPassword, setHasPassword] = useState(false)
  const [signOutFailed, setSignOutFailed] = useState(false)

  useEffect(() => {
    if (!open) return
    authClient
      .listAccounts()
      .then(({ data }) =>
        setHasPassword(!!data?.some((account) => account.providerId === 'credential')),
      )
      // the sheet still signs out
      .catch(console.error)
  }, [open])

  async function signOut() {
    const { error } = await authClient.signOut()
    if (error) return setSignOutFailed(true)
    // everything on screen was read as this account
    window.location.reload()
  }

  return (
    <Sheet open={open} title="Your account" onClose={onClose}>
      <p>
        Signed in as <b>{nickname}</b>.
      </p>
      {/* unmounted when closed, so what was typed does not stay */}
      {open && <ChangeNickname nickname={nickname} onRenamed={onRenamed} />}
      {open && hasPassword && <ChangePassword />}
      <Button onClick={() => void signOut()}>Sign out</Button>
      {signOutFailed && <p role="alert">Signing out did not work. Try again.</p>}
      {open && <DeleteAccount />}
    </Sheet>
  )
}

function ChangeNickname({ nickname, onRenamed }: Pick<Props, 'nickname' | 'onRenamed'>) {
  const [typed, setTyped] = useState(nickname)
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<'saved' | 'blank' | 'failed' | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    // the input stops an empty or too long one, but not one of spaces
    const parsed = nicknameInput.safeParse(typed)
    if (!parsed.success) return setOutcome('blank')
    setSending(true)
    setOutcome(null)
    const { error } = await authClient.updateUser({ nickname: parsed.data })
    setSending(false)
    if (error) return setOutcome('failed')
    setTyped(parsed.data)
    onRenamed(parsed.data)
    setOutcome('saved')
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <Field label="Nickname" maxLength={NICKNAME_MAX} value={typed} onChange={setTyped} />
      <Button type="submit" disabled={sending}>
        Save nickname
      </Button>
      {outcome === 'saved' && <p role="status">Nickname saved.</p>}
      {outcome === 'blank' && <p role="alert">Type a nickname first.</p>}
      {outcome === 'failed' && <p role="alert">Saving it did not work. Try again.</p>}
    </form>
  )
}

function DeleteAccount() {
  const [asked, setAsked] = useState(false)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState<'old session' | 'other' | null>(null)

  async function remove() {
    setSending(true)
    setFailed(null)
    const { error } = await authClient.deleteUser()
    if (error) {
      setSending(false)
      return setFailed(error.code === 'SESSION_EXPIRED' ? 'old session' : 'other')
    }
    // everything on screen was read as this account
    window.location.reload()
  }

  if (!asked)
    return (
      <button
        type="button"
        className="py-1 text-sm font-extrabold underline"
        onClick={() => setAsked(true)}
      >
        Delete account
      </button>
    )

  return (
    <div className="grid gap-3">
      <p className="text-sm">
        This deletes your account and your reports for good. Your scores are kept without your name.
      </p>
      <Button disabled={sending} onClick={() => void remove()}>
        Delete for good
      </Button>
      <Button
        onClick={() => {
          setAsked(false)
          setFailed(null)
        }}
      >
        Keep my account
      </Button>
      {failed === 'old session' && (
        <p role="alert">To delete your account, first sign out and sign in again.</p>
      )}
      {failed === 'other' && <p role="alert">Deleting it did not work. Try again.</p>}
    </div>
  )
}

function ChangePassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<'changed' | 'wrong' | 'failed' | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSending(true)
    setOutcome(null)
    const { error } = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      // whoever else was signed in with the old one is out
      revokeOtherSessions: true,
    })
    setSending(false)
    if (error) return setOutcome(error.code === 'INVALID_PASSWORD' ? 'wrong' : 'failed')
    setCurrent('')
    setNext('')
    setOutcome('changed')
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <Field
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={setCurrent}
      />
      <NewPasswordField label="New password" value={next} onChange={setNext} />
      <Button type="submit" disabled={sending}>
        Change password
      </Button>
      {outcome === 'changed' && <p role="status">Password changed.</p>}
      {outcome === 'wrong' && <p role="alert">That is not your current password.</p>}
      {outcome === 'failed' && <p role="alert">Changing it did not work. Try again.</p>}
    </form>
  )
}
