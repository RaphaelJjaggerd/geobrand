// The rewarded ad the player watches for a hint (PRD §3.4, OQ12). An ad provider is a component:
// it plays an ad, calls `onReward` when the viewer earned it and `onClose` when they leave early.
// Only the test provider exists; the live one waits on the Ad Manager approval (OQ5).
import { useEffect, useRef } from 'react'

import { Button } from '~/shared/ui/Button'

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
  // not a modal sheet: the Leave button stays tappable while an ad plays, and a tap on it must not end the ad
  return (
    <div
      role="dialog"
      aria-label="Test ad"
      className="fixed inset-x-2.5 bottom-[calc(10px+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-[460px] flex-col gap-3.5 rounded-[26px] border-3 border-ink bg-paper p-[18px] text-ink shadow-sheet"
    >
      <h2 className="text-[22px] font-extrabold leading-tight tracking-tight">Test ad</h2>
      <p data-testid="test-ad">This is a test ad. Your hint comes when it ends.</p>
      <Button onClick={onClose}>Close ad</Button>
    </div>
  )
}

export const AdView = TestAd
