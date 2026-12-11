// The Practice sheet (PRD §3.4, §3.12): how many free rounds are left, then what to practise.
// With none left both choices lead to the Plus page.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { ensureGuest } from '~/features/account'
import { Button } from '~/shared/ui/Button'
import { Sheet } from '~/shared/ui/Sheet'

import { practiceLeft } from './functions'
import { localDate } from './local-date'

type Left = Awaited<ReturnType<typeof practiceLeft>>

const wording = ({ plus, left }: Left) =>
  plus
    ? 'Plus: practice as much as you like.'
    : left
      ? `${left} free ${left === 1 ? 'round' : 'rounds'} left today.`
      : 'No free rounds left today. Plus has no limit.'

type Props = {
  open: boolean
  onClose: () => void
  // brands practice has no screen yet
  onBrands: () => void
}

export function PracticeSheet({ open, onClose, onBrands }: Props) {
  // undefined until read, null when it could not be
  const [left, setLeft] = useState<Left | null>()
  const navigate = useNavigate()

  // read each time it opens: a round started since then has used one
  useEffect(() => {
    if (!open) return
    // not the last count: a round started since has made it one too many
    setLeft(undefined)
    ensureGuest()
      .then(() => practiceLeft({ data: { date: localDate() } }))
      .then(setLeft)
      .catch((error) => {
        console.error(error)
        setLeft(null)
      })
  }, [open])

  const none = left?.left === 0
  const go = (to: '/places' | '/plus') => {
    onClose()
    void navigate({ to })
  }

  return (
    <Sheet open={open} title="Practice" onClose={onClose}>
      <p className="text-sm" data-testid="practice-left">
        {left === undefined
          ? ' '
          : left === null
            ? 'Could not read your rounds left.'
            : wording(left)}
      </p>
      <Button look="lime" onClick={() => (none ? go('/plus') : (onClose(), onBrands()))}>
        Brands and athletes
      </Button>
      <Button look="sun" onClick={() => go(none ? '/plus' : '/places')}>
        Places: countries, regions, cities
      </Button>
    </Sheet>
  )
}
