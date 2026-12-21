// What the Today card holds once a waitlisted player's one game is gone (PRD §3.15).
// 10C.2 adds the score, the countdown, the place on the list and Share.
import { useNavigate } from '@tanstack/react-router'

import { Button } from '~/shared/ui/Button'

export function WaitlistCard() {
  const navigate = useNavigate()
  return (
    <>
      <h1 className="text-[34px] font-extrabold leading-none tracking-tight web:text-[44px]">
        You're on the waitlist
      </h1>
      <p>That was your one game for now. Daily rounds start for everyone at launch.</p>
      <Button look="primary" onClick={() => void navigate({ to: '/challenges' })}>
        See the challenges
      </Button>
    </>
  )
}
