// The Plus page (PRD §3.12). Prices come from the price settings; buying is M6, so the
// button asks a guest for an account and says payments are not open yet to anyone else.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { FREE_ARCHIVE_DAYS } from '~/core/plus'
import { ensureGuest, SignInSheet, useAccount } from '~/features/account'
import { Button, IconButton } from '~/shared/ui/Button'
import { CloseIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'
import { Toast } from '~/shared/ui/Toast'
import { useToast } from '~/shared/ui/useToast'

import { plusPage } from './functions'

type Page = Awaited<ReturnType<typeof plusPage>>

const names = {
  monthly: { name: 'Monthly', per: 'a month' },
  yearly: { name: 'Yearly', per: 'a year' },
  lifetime: { name: 'Lifetime', per: 'once' },
}

/** Dollars from cents: $2.99, and $24 when there are no cents to show. */
export const dollars = (cents: number) =>
  `$${cents % 100 === 0 ? cents / 100 : (cents / 100).toFixed(2)}`

export function Plus() {
  const [page, setPage] = useState<Page | null>()
  // the middle plan is the one the prototype has chosen
  const [chosen, setChosen] = useState<string>()
  const [account] = useAccount()
  const [asking, setAsking] = useState(false)
  const [toast, showToast] = useToast()
  const navigate = useNavigate()

  useEffect(() => {
    ensureGuest()
      .then(() => plusPage())
      .then(setPage)
      .catch((error) => {
        console.error(error)
        setPage(null)
      })
  }, [])

  const plan = page?.plans.find((p) => p.id === chosen) ?? page?.plans[1] ?? page?.plans[0]

  // buying needs an account first, so a purchase is never tied to a guest session that could
  // be lost; the checkout itself comes with M6
  const buy = () => (account ? showToast('Payments open soon.') : setAsking(true))

  return (
    <div className="h-dvh overflow-y-auto bg-pink">
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight">Plus</h1>
          <IconButton label="Close" round onClick={() => void navigate({ to: '/' })}>
            <CloseIcon />
          </IconButton>
        </div>
        <Panel className="flex flex-col gap-2 p-4">
          <p>No ads</p>
          <p>Unlimited practice</p>
          <p>Every past round, not only the last {FREE_ARCHIVE_DAYS} days</p>
          <p>Unlimited hints</p>
          <p>Rooms for 12, and you pick the round</p>
        </Panel>
        {page === null && <p role="alert">The plans could not be loaded. Try again in a moment.</p>}
        {page?.plus ? (
          <Panel className="p-4">
            <p role="status">Plus is on. Everything is unlocked.</p>
          </Panel>
        ) : (
          page && (
            <>
              <div role="group" aria-label="Plan" className="grid gap-2.5">
                {page.plans.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={plan?.id === p.id}
                    onClick={() => setChosen(p.id)}
                    className="flex items-center justify-between gap-3 rounded-2xl border-3 border-ink bg-paper p-4 text-left aria-pressed:bg-sun"
                  >
                    <b>{names[p.id].name}</b>
                    <span>
                      <b data-testid={`price-${p.id}`}>{dollars(p.cents)}</b> {names[p.id].per}
                    </span>
                  </button>
                ))}
              </div>
              <Button look="blue" disabled={!plan} onClick={buy}>
                Get Plus
              </Button>
              <p className="text-center text-sm">Payments open soon. No payment is taken yet.</p>
            </>
          )
        )}
      </div>
      <SignInSheet
        reason={account === null && asking ? 'plus' : null}
        onClose={() => setAsking(false)}
      />
      <Toast message={toast} />
    </div>
  )
}
