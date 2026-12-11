// The Your account sheet (PRD §3.6): who is signed in, change password, sign out.
// 4.3 adds the nickname and deleting the account.
import { useEffect, useState, type FormEvent } from 'react'

import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

import { Field, NewPasswordField } from './Field'
import { authClient } from './guest'

type Props = {
  open: boolean
  nickname: string
  onClose: () => void
}

export function AccountSheet({ open, nickname, onClose }: Props) {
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
      {open && hasPassword && <ChangePassword />}
      <Button onClick={() => void signOut()}>Sign out</Button>
      {signOutFailed && <p role="alert">Signing out did not work. Try again.</p>}
    </Sheet>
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
