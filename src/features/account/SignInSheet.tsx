// The Save your progress sheet (PRD §3.6): why it is asking, then Google, then Facebook,
// then email, by a sign-in link or a password.
import { useEffect, useState, type FormEvent } from 'react'

import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

import { Field, NewPasswordField } from './Field'
import { signInMethods } from './functions'
import { authClient } from './guest'

/** What asked for an account; the wording is the prototype's. */
const reasons = {
  account:
    'An account keeps your streak, puts you on the leaderboard and lets you host rooms. Playing never needs one.',
  plus: 'Create an account first, so your Plus is never lost.',
  room: 'Hosting a room needs a free account. Friends can join without one.',
  preview: 'Join the waitlist with a free account and get one game now.',
}

export type SignInReason = keyof typeof reasons

/** The email form on show: what its button says, and where its links lead. */
const forms = {
  link: { submit: 'Send me a sign-in link', others: ['password'] },
  password: { submit: 'Sign in', others: ['signUp', 'forgot', 'link'] },
  signUp: { submit: 'Create account', others: ['password'] },
  forgot: { submit: 'Send me a reset link', others: ['password'] },
} as const

type Form = keyof typeof forms

const linkText = (to: Form, from: Form) =>
  ({
    link: 'Email me a link instead',
    password: from === 'link' ? 'Use a password instead' : 'Sign in with a password',
    signUp: 'Create an account',
    forgot: 'Forgot password?',
  })[to]

// `again`: sending once more may cure the failure, so it offers Try again
type Outcome = { sent: string } | { failed: string; again?: true } | null

const failed = { failed: 'That did not go through.', again: true } as const
// a provider that failed: Try again would mail the email form, so it offers none
const providerFailed = { failed: 'That did not go through.' }
// said when a mailed link or a provider sends the player back with ?error=
const cameBackFailed = {
  failed: 'That sign-in did not work. The link may have expired or been used already: try again.',
}

type Props = {
  // null: the sheet is closed
  reason: SignInReason | null
  onClose: () => void
}

export function SignInSheet({ reason, onClose }: Props) {
  const [methods, setMethods] = useState({ google: false, facebook: false })
  const [form, setForm] = useState<Form>('link')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>(null)
  // opened by a failed return, whatever asked for it
  const [cameBack, setCameBack] = useState(false)

  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('error')) return
    // taken off the address, so that loading the page again does not say it again
    url.searchParams.delete('error')
    url.searchParams.delete('error_description')
    window.history.replaceState(window.history.state, '', url)
    setOutcome(cameBackFailed)
    setCameBack(true)
  }, [])

  useEffect(() => {
    signInMethods()
      .then(setMethods)
      // the email form still works
      .catch(console.error)
  }, [])

  // every way of signing in leaves the page, and comes back to where the player was
  const callbackURL = () => window.location.pathname

  async function withProvider(provider: 'google' | 'facebook') {
    const { error } = await authClient.signIn.social({
      provider,
      callbackURL: callbackURL(),
      // without it, a player who cancels lands on Better Auth's own error page
      errorCallbackURL: callbackURL(),
    })
    if (error) setOutcome(providerFailed)
  }

  async function send(): Promise<Outcome> {
    if (form === 'link') {
      const { error } = await authClient.signIn.magicLink({ email, callbackURL: callbackURL() })
      return error ? failed : { sent: `Check your email for the link. We sent it to ${email}.` }
    }
    if (form === 'signUp') {
      const { error } = await authClient.signUp.email({
        // no name asked for: the nickname starts as the first part of the email
        name: '',
        email,
        password,
        callbackURL: callbackURL(),
      })
      return error
        ? failed
        : { sent: `Check your email to confirm your address. We sent it to ${email}.` }
    }
    if (form === 'forgot') {
      const { error } = await authClient.requestPasswordReset({
        email,
        redirectTo: '/reset-password',
      })
      return error ? failed : { sent: `If ${email} has an account, a reset link is on its way.` }
    }
    // success loads the page again, signed in
    const { error } = await authClient.signIn.email({
      email,
      password,
      callbackURL: callbackURL(),
    })
    if (!error) return null
    if (error.code === 'EMAIL_NOT_VERIFIED')
      return { failed: 'Confirm your email first: we have sent you a new link.' }
    return error.code === 'INVALID_EMAIL_OR_PASSWORD'
      ? { failed: 'Wrong email or password.' }
      : failed
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    setSending(true)
    setOutcome(null)
    try {
      setOutcome(await send())
    } catch (error) {
      // the network is down: said as a refusal is, and the button is free again
      console.error(error)
      setOutcome(failed)
    } finally {
      setSending(false)
    }
  }

  function show(next: Form) {
    setForm(next)
    setPassword('')
    setOutcome(null)
  }

  function close() {
    show('link')
    setCameBack(false)
    onClose()
  }

  return (
    <Sheet open={reason !== null || cameBack} title="Save your progress" onClose={close}>
      <p data-testid="sign-in-reason" className="text-sm">
        {reasons[reason ?? 'account']}
      </p>
      {methods.google && (
        <Button look="blue" onClick={() => void withProvider('google')}>
          Continue with Google
        </Button>
      )}
      {methods.facebook && (
        <Button onClick={() => void withProvider('facebook')}>Continue with Facebook</Button>
      )}
      <form onSubmit={submit} className="grid gap-3">
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
        {form === 'password' && (
          <Field
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
          />
        )}
        {form === 'signUp' && (
          <NewPasswordField label="Password" value={password} onChange={setPassword} />
        )}
        <Button look="primary" type="submit" disabled={sending}>
          {sending ? (form === 'password' ? 'Signing in…' : 'Sending…') : forms[form].submit}
        </Button>
      </form>
      {outcome && 'sent' in outcome && (
        <div className="grid gap-2 text-center">
          <p role="status">{outcome.sent}</p>
          <Button type="button" disabled={sending} onClick={() => void submit()}>
            Send again
          </Button>
        </div>
      )}
      {outcome && 'failed' in outcome && (
        <div className="grid gap-2 text-center">
          <p role="alert">{outcome.failed}</p>
          {outcome.again && (
            <Button type="button" disabled={sending} onClick={() => void submit()}>
              Try again
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-x-4 text-[13px]">
        {forms[form].others.map((other) => (
          <button
            key={other}
            type="button"
            className="py-1 font-extrabold underline"
            onClick={() => show(other)}
          >
            {linkText(other, form)}
          </button>
        ))}
      </div>
    </Sheet>
  )
}
