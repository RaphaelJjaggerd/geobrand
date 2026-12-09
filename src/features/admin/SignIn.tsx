// The bare owner sign-in (PRD §3.9) until the player sign-in sheet exists (4.1a):
// a magic link, which only an address in ADMIN_EMAILS turns into an admin.
import { useState, type FormEvent } from 'react'

import { authClient } from '~/features/account'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'

export function SignIn() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')

  async function send(event: FormEvent) {
    event.preventDefault()
    setState('sending')
    const { error } = await authClient.signIn.magicLink({ email, callbackURL: '/admin' })
    setState(error ? 'failed' : 'sent')
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-4 p-4">
      <Panel className="grid gap-3 p-5">
        <h1 className="text-2xl font-extrabold tracking-tight">Admin sign-in</h1>
        <form onSubmit={send} className="grid gap-3">
          <label className="grid gap-1 font-bold">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-12 rounded-xl border-3 border-ink px-3 font-normal"
            />
          </label>
          <Button look="lime" type="submit" disabled={state === 'sending'}>
            Send me a sign-in link
          </Button>
        </form>
        {state === 'sent' && <p role="status">Check your email for the link.</p>}
        {state === 'failed' && <p role="alert">The link could not be sent. Try again.</p>}
      </Panel>
    </main>
  )
}
