// The Plus page (PRD §3.12). Prices come from the price settings; the button asks a guest
// for an account, and sends anyone else to the provider's checkout.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { ensureGuest, SignInSheet, useAccount } from '~/features/account'
import { Button, IconButton } from '~/shared/ui/Button'
import { CloseIcon } from '~/shared/ui/icons'
import { Panel } from '~/shared/ui/Panel'
import { Toast } from '~/shared/ui/Toast'
import { useToast } from '~/shared/ui/useToast'

import { billingPortal, plusPage, startCheckout } from './functions'

type Page = Awaited<ReturnType<typeof plusPage>>

const names = {
  monthly: { name: 'Monthly', per: 'a month' },
  yearly: { name: 'Yearly', per: 'a year' },
  lifetime: { name: 'Lifetime', per: 'once' },
}

/** What the yearly plan saves against twelve months of the monthly one, as a whole percent. */
const saving = (plans: Page['plans']) => {
  const monthly = plans.find((p) => p.id === 'monthly')?.cents
  const yearly = plans.find((p) => p.id === 'yearly')?.cents
  return monthly && yearly ? Math.round((1 - yearly / (monthly * 12)) * 100) : 0
}

/** The perks, with the free amounts Plus is set against (from settings, not written here). */
const perks = (page: Page | null | undefined) => [
  'No ads',
  page ? `Unlimited practice (free: ${page.practicePerDay} a day)` : 'Unlimited practice',
  page ? `Every past round (free: last ${page.archiveDays} days)` : 'Every past round',
  'Unlimited hints',
  'Rooms for 12, and you pick the round',
]

/** Dollars from cents: $2.99, and $24 when there are no cents to show. */
const dollars = (cents: number) => `$${cents % 100 === 0 ? cents / 100 : (cents / 100).toFixed(2)}`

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

  const saved = page ? saving(page.plans) : 0
  const plan = page?.plans.find((p) => p.id === chosen) ?? page?.plans[1] ?? page?.plans[0]

  // buying needs an account first, so a purchase is never tied to a guest session that could
  // be lost
  const buy = () => {
    if (!account) return setAsking(true)
    if (!plan) return
    startCheckout({ data: { plan: plan.id } })
      .then(({ url }) => window.location.assign(url))
      .catch((error) => {
        console.error(error)
        showToast('Checkout could not start. Try again in a moment.')
      })
  }

  const manage = () =>
    billingPortal()
      .then((url) => url && window.location.assign(url))
      .catch((error) => {
        console.error(error)
        showToast('The subscription page could not open. Try again in a moment.')
      })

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
          {perks(page).map((text) => (
            <p key={text} className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="size-6 flex-none rounded-full border-3 border-ink bg-lime"
              />
              {text}
            </p>
          ))}
        </Panel>
        {page === null && <p role="alert">The plans could not be loaded. Try again in a moment.</p>}
        {page && !page.plus && !page.manage && (
          <div role="group" aria-label="Plan" className="mt-2 grid grid-cols-3 gap-2">
            {page.plans.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={plan?.id === p.id}
                onClick={() => setChosen(p.id)}
                className="relative flex flex-col items-center gap-0.5 rounded-2xl border-3 border-ink bg-paper px-1.5 pt-4 pb-3 aria-pressed:-translate-x-0.5 aria-pressed:-translate-y-0.5 aria-pressed:bg-sun aria-pressed:shadow-drop"
              >
                <b>{names[p.id].name}</b>
                <b
                  data-testid={`price-${p.id}`}
                  className="text-[26px] font-extrabold tracking-tight"
                >
                  {dollars(p.cents)}
                </b>
                <span className="text-sm">{names[p.id].per}</span>
                {p.id === 'yearly' && saved > 0 && (
                  <span className="absolute -top-3 rounded-full border-2 border-ink bg-lime px-2.5 py-0.5 text-[11px] font-extrabold whitespace-nowrap">
                    Save {saved}%
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
        {page && (
          <>
            <Button look="blue" disabled={page.plus || page.manage || !plan} onClick={buy}>
              {page.plus ? 'Plus is on' : 'Get Plus'}
            </Button>
            {page.manage && (
              <Button look="plain" onClick={manage}>
                Manage subscription
              </Button>
            )}
            <p className="text-center text-sm">
              {page.plus
                ? 'Thanks! Everything is unlocked.'
                : page.manage
                  ? 'Your subscription has not ended. Open it to update your card.'
                  : 'You pay on Stripe’s secure page.'}
            </p>
          </>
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
