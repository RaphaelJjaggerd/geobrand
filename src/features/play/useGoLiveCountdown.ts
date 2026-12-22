// The go-live countdown of the landing page and the waitlist screen (PRD §3.15).
import { useEffect, useState } from 'react'

import { untilGoLive } from './countdown'

/** Time to the go-live date, once the browser has the clock (nothing on the server render). */
export function useGoLiveCountdown(goLiveAt: string | null) {
  const [left, setLeft] = useState<string | null>(null)
  useEffect(() => {
    if (!goLiveAt) return setLeft(null)
    const tick = () => setLeft(untilGoLive(goLiveAt))
    tick()
    const timer = setInterval(tick, 10_000)
    return () => clearInterval(timer)
  }, [goLiveAt])
  return left
}
