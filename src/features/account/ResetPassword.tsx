// Where a password reset link lands (PRD §3.6): choose the new password.
import { Link } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'

import { Button } from '~/shared/ui/Button'

import { NewPasswordField } from './Field'
import { authClient } from './guest'

// no token: the link was used or has expired, or the address was typed by hand
export function ResetPassword({ token }: { token: string | undefined }) {
  const [password, setPassword] = useState('')
  const [sending, setSending] = useState(false)
  const [state, setState] = useState<'idle' | 'changed' | 'expired' | 'failed'>(
    token ? 'idle' : 'expired',
  )

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSending(true)
    const { error } = await authClient.resetPassword({ newPassword: password, token })
    setSending(false)
    if (!error) return setState('changed')
    setState(error.code === 'INVALID_TOKEN' ? 'expired' : 'failed')
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="flex w-full max-w-[460px] flex-col gap-3.5 rounded-3xl border-3 border-ink bg-paper p-5 shadow-sheet">
        <h1 className="text-[22px] font-extrabold leading-tight tracking-tight">
          Choose a new password
        </h1>
        {(state === 'idle' || state === 'failed') && (
          <form onSubmit={submit} className="grid gap-3">
            <NewPasswordField label="New password" value={password} onChange={setPassword} />
            <Button look="primary" type="submit" disabled={sending}>
              Save new password
            </Button>
          </form>
        )}
        {state === 'changed' && <p role="status">Password changed. Sign in with your new one.</p>}
        {state === 'expired' && (
          <p role="alert">
            That reset link no longer works. Ask for a new one with “Forgot password?” when you sign
            in.
          </p>
        )}
        {state === 'failed' && <p role="alert">Saving it did not work. Try again.</p>}
        <Link to="/" className="self-center py-1 text-[13px] font-extrabold underline">
          Back to today
        </Link>
      </div>
    </main>
  )
}
