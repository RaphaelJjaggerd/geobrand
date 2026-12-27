// The public contest page (PRD §3.15): partner, logo, prize, dates, terms, claim window, Join,
// the share link and its QR code.
import { getRouteApi } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { longDate } from '~/core/dates'
import { ensureGuest, SignInSheet, useAccount } from '~/features/account'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'

import { contestPage, joinContest } from './functions'
import { ContestBoard } from './ContestBoard'
import { Qr } from './Qr'

const route = getRouteApi('/challenge/$code')

type Page = Awaited<ReturnType<typeof contestPage>>

export function ContestPage() {
  const { code } = route.useParams()
  const [page, setPage] = useState<Page | undefined>()
  const [account] = useAccount()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    contestPage({ data: { code } })
      .then(setPage)
      .catch((failure) => {
        console.error(failure)
        setPage(null)
      })
  }, [code])

  const join = async () => {
    if (!account) {
      await ensureGuest()
      return setAsking(true)
    }
    setBusy(true)
    setError('')
    try {
      await joinContest({ data: { code } })
      setPage(await contestPage({ data: { code } }))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const link =
    typeof window === 'undefined' ? '' : `${window.location.origin}/challenge/${page?.code ?? code}`

  return (
    <div className="h-dvh overflow-y-auto bg-lime">
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))]">
        {page === undefined ? (
          <p>Loading…</p>
        ) : page === null ? (
          <Panel className="p-4">
            <h1 className="text-2xl font-extrabold">No challenge here</h1>
            <p>There is no challenge with that code.</p>
          </Panel>
        ) : (
          <>
            <div className="flex items-center gap-3">
              {page.hasLogo && (
                <img
                  src={`/api/contest-logo/${page.id}`}
                  alt={`${page.partnerName} logo`}
                  className="h-16 w-16 rounded-xl border-3 border-ink bg-paper object-contain"
                />
              )}
              <h1 className="text-3xl font-extrabold tracking-tight">{page.partnerName}</h1>
            </div>
            <Panel className="flex flex-col gap-2 p-4">
              <p className="text-xl font-bold">Prize: {page.prize}</p>
              <p>
                <span data-testid="contest-starts">
                  <span className="whitespace-nowrap">
                    {page.starts ? `${page.starts}, until` : `${longDate(page.firstDay)} to`}
                  </span>{' '}
                  <span className="whitespace-nowrap">{longDate(page.lastDay)}</span>
                </span>{' '}
                · {page.city}, {page.countryName}
              </p>
              <p>
                {page.winnersPerDay === 1 ? '1 winner' : '2 winners'} a day · collect within{' '}
                {page.claimDays} days
              </p>
              <p>Join code: {page.code}</p>
            </Panel>
            {page.myPrize && (
              <Panel className="flex flex-col gap-2 p-4">
                <h2 className="text-lg font-bold">You won place {page.myPrize.place}</h2>
                <p className="whitespace-pre-line [overflow-wrap:anywhere]">
                  Your prize: {page.myPrize.prize}
                </p>
                <p>
                  Won on {longDate(page.myPrize.day)}. Collect it within {page.claimDays} days.
                </p>
              </Panel>
            )}
            <Panel className="flex flex-col gap-2 p-4">
              {page.member ? (
                <p className="text-lg font-bold">You are in this challenge</p>
              ) : page.ended ? (
                <p className="text-lg font-bold">This challenge has ended</p>
              ) : page.starts ? (
                <p className="text-lg font-bold">Joining opens at launch.</p>
              ) : (
                <Button look="primary" onClick={() => void join()} disabled={busy}>
                  Join
                </Button>
              )}
              {error && <p role="alert">{error}</p>}
            </Panel>
            {page.board && (
              <Panel className="flex flex-col gap-2 p-4">
                <h2 className="text-lg font-bold">
                  {page.ended ? 'Final day' : 'Today'}'s board · {longDate(page.board.date)}
                </h2>
                {page.board.top.length === 0 && !page.board.own ? (
                  <p>
                    {page.ended
                      ? 'No one finished that day.'
                      : "No one has finished today's round yet."}
                  </p>
                ) : (
                  <ContestBoard board={page.board} />
                )}
              </Panel>
            )}
            <Panel className="flex flex-col items-center gap-2 p-4">
              <Qr text={link} label={`QR code for the ${page.partnerName} challenge page`} />
              <p className="break-all text-sm">{link}</p>
            </Panel>
            <Panel className="p-4">
              <h2 className="text-lg font-bold">Terms</h2>
              <p className="whitespace-pre-line">{page.terms}</p>
            </Panel>
          </>
        )}
      </div>
      <SignInSheet reason={asking ? 'account' : null} onClose={() => setAsking(false)} />
    </div>
  )
}
