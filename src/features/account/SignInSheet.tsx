// The Save your progress sheet (PRD §3.6): why it is asking, then Google, then email.
import { useEffect, useState, type FormEvent } from 'react'

import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

import { signInMethods } from './functions'
import { authClient } from './guest'

/** What asked for an account; the wording is the prototype's. */
const reasons = {
  account:
    'An account keeps your streak, puts you on the leaderboard and lets you host rooms. Playing never needs one.',
  plus: 'Create an account first, so your Plus is never lost.',
  room: 'Hosting a room needs a free account. Friends can join without one.',
}

export type SignInReason = keyof typeof reasons

type Props = {
  // null: the sheet is closed
  reason: SignInReason | null
  onClose: () => void
}

export function SignInSheet({ reason, onClose }: Props) {
  const [google, setGoogle] = useState(false)
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')

  useEffect(() => {
    signInMethods()
      .then((methods) => setGoogle(methods.google))
      // the email form still works
      .catch(console.error)
  }, [])

  // either way of signing in leaves the page, and comes back to where the player was
  const callbackURL = () => window.location.pathname

  async function withGoogle() {
    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: callbackURL(),
    })
    if (error) setState('failed')
  }

  async function sendLink(event: FormEvent) {
    event.preventDefault()
    setState('sending')
    const { error } = await authClient.signIn.magicLink({ email, callbackURL: callbackURL() })
    setState(error ? 'failed' : 'sent')
  }

  function close() {
    setState('idle')
    onClose()
  }

  return (
    <Sheet open={reason !== null} title="Save your progress" onClose={close}>
      <p data-testid="sign-in-reason" className="text-sm">
        {reasons[reason ?? 'account']}
      </p>
      {google && (
        <Button look="blue" onClick={() => void withGoogle()}>
          Continue with Google
        </Button>
      )}
      <form onSubmit={sendLink} className="grid gap-3">
        <label className="grid gap-1 text-sm font-bold">
          Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="h-12 rounded-xl border-3 border-ink px-3 text-base font-normal"
          />
        </label>
        <Button look="primary" type="submit" disabled={state === 'sending'}>
          Send me a sign-in link
        </Button>
      </form>
      {state === 'sent' && <p role="status">Check your email for the link.</p>}
      {state === 'failed' && <p role="alert">Signing in did not work. Try again.</p>}
    </Sheet>
  )
}
