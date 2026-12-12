// The rewarded ad the player watches for a hint (PRD §3.4, OQ12). An ad provider is a component:
// it plays an ad, calls `onReward` when the viewer earned it and `onClose` when they leave early.
// Only the test provider exists; the live one waits on the Ad Manager approval (OQ5).
import { useEffect, useRef } from 'react'

import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

export type AdProps = { onReward: () => void; onClose: () => void }

export const TEST_AD_SECONDS = 3

/** A stand-in ad for development and the end-to-end checks: it "plays" a few seconds, then rewards. */
export function TestAd({ onReward, onClose }: AdProps) {
  // the timer ends with the ad: closing it, or leaving the entry, unmounts it and nothing is granted
  const reward = useRef(onReward)
  reward.current = onReward
  useEffect(() => {
    const timer = setTimeout(() => reward.current(), TEST_AD_SECONDS * 1000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <Sheet open title="Test ad" onClose={onClose}>
      <p data-testid="test-ad">This is a test ad. Your hint comes when it ends.</p>
      <Button onClick={onClose}>Close ad</Button>
    </Sheet>
  )
}

export const AdView = TestAd
