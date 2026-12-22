// What the Today card holds once a waitlisted player's one game is gone (PRD §3.15): the score,
// the countdown to launch, their place on the list and Share.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { APP_NAME } from '~/shared/ui/app-name'
import { Button } from '~/shared/ui/Button'

import { waitlistStatus } from './functions'
import { useGoLiveCountdown } from './useGoLiveCountdown'

export function WaitlistCard() {
  const navigate = useNavigate()
  const [status, setStatus] = useState<Awaited<ReturnType<typeof waitlistStatus>>>()
  const left = useGoLiveCountdown(status?.goLiveAt ?? null)

  useEffect(() => {
    // without an answer the card still says where the player stands
    waitlistStatus().then(setStatus).catch(console.error)
  }, [])

  const score = status?.score?.toLocaleString('en-US')
  return (
    <>
      <h1 className="text-[34px] font-extrabold leading-none tracking-tight web:text-[44px]">
        You're on the waitlist
      </h1>
      {status?.place != null && (
        <p data-testid="waitlist-place" className="text-lg font-extrabold">
          You're #{status.place.toLocaleString('en-US')} on the list
        </p>
      )}
      {score !== undefined && (
        <p>
          Your score:{' '}
          <b data-testid="waitlist-score" className="tabular-nums">
            {score}
          </b>{' '}
          / 5,000
        </p>
      )}
      <p>That was your one game for now. Daily rounds start for everyone at launch.</p>
      {left && (
        <p className="font-bold">
          Opens to everyone in <span data-testid="go-live-countdown">{left}</span>
        </p>
      )}
      {score !== undefined && <ShareScore score={score} />}
      <Button onClick={() => void navigate({ to: '/challenges' })}>See the challenges</Button>
    </>
  )
}

/** The phone's share sheet where there is one, else the clipboard. */
function ShareScore({ score }: { score: string }) {
  // when both refuse, the text is left where it can be copied by hand
  const [copy, setCopy] = useState<{ state: 'copied' | 'failed'; text: string }>()

  const share = async () => {
    const message = `I scored ${score} on ${APP_NAME}, can you beat me?`
    const url = `${window.location.origin}/`
    if (navigator.share) {
      try {
        return await navigator.share({ text: message, url })
      } catch (error) {
        // the player closed the sheet: nothing more to do
        if ((error as Error).name === 'AbortError') return
      }
    }
    const text = `${message} ${url}`
    try {
      // `navigator.clipboard` is missing on a page that is not secure, which also throws here
      await navigator.clipboard.writeText(text)
      setCopy({ state: 'copied', text })
    } catch {
      setCopy({ state: 'failed', text })
    }
  }

  return (
    <>
      {copy?.state === 'failed' && (
        <textarea
          readOnly
          aria-label="Share text"
          rows={3}
          value={copy.text}
          className="rounded-2xl border-3 border-ink bg-paper p-3 font-mono text-sm"
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
      <Button look="blue" onClick={() => void share()}>
        {copy?.state === 'copied' ? 'Copied!' : 'Share'}
      </Button>
    </>
  )
}
