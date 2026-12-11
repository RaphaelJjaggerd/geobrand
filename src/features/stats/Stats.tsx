// Your numbers, your last rounds and today's leaderboard (PRD §3.12).
import { useEffect, useState } from 'react'

import { ensureGuest, SignInSheet, type SignInReason } from '~/features/account'
import { localDate } from '~/features/play'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Shell } from '~/shared/ui/Shell'
import { Tile } from '~/shared/ui/Tile'

import { myStats } from './functions'
import { LastRounds } from './LastRounds'
import { Leaderboard } from './Leaderboard'

type Numbers = Awaited<ReturnType<typeof myStats>>

export function Stats() {
  // undefined while loading, null when it did not load
  const [stats, setStats] = useState<Numbers | null>()
  const [signIn, setSignIn] = useState<SignInReason | null>(null)

  useEffect(() => {
    ensureGuest()
      .then(() => myStats({ data: { date: localDate() } }))
      .then(setStats)
      .catch((error) => {
        console.error(error)
        setStats(null)
      })
  }, [])

  return (
    <Shell current="/stats">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))] web:pt-28">
        <h1 className="text-3xl font-extrabold tracking-tight">Stats</h1>
        {stats === null && (
          <Panel className="p-4">
            <p role="alert">Your stats could not be loaded. Try again in a moment.</p>
          </Panel>
        )}
        {stats && (
          <>
            <div data-testid="tiles" className="grid grid-cols-2 gap-2.5 web:grid-cols-4">
              {/* a guest has no streak: it is for accounts */}
              {stats.streak !== null && (
                <Tile value={String(stats.streak)} label="Day streak" tone="sun" />
              )}
              <Tile
                value={stats.best?.toLocaleString('en-US') ?? '–'}
                label="Best score"
                tone="lime"
              />
              <Tile value={stats.played.toLocaleString('en-US')} label="Rounds played" />
              <Tile
                value={stats.regionPct === null ? '–' : `${stats.regionPct}%`}
                label="Right region"
                tone="pink"
              />
            </div>
            {stats.streak === null && (
              <Button look="sun" onClick={() => setSignIn('account')}>
                Sign in to keep a streak
              </Button>
            )}
            <h2 className="mt-1.5 text-xl font-extrabold">Your last rounds</h2>
            {stats.last.length ? (
              <LastRounds rounds={stats.last} />
            ) : (
              <Panel className="p-4">
                <p>Finish a round and its score shows here.</p>
              </Panel>
            )}
            <Leaderboard guest={stats.streak === null} onSignIn={() => setSignIn('account')} />
          </>
        )}
      </div>
      <SignInSheet reason={signIn} onClose={() => setSignIn(null)} />
    </Shell>
  )
}
