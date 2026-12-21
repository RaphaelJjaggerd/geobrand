// What a visitor without an account sees at `/` during the preview (PRD §3.15): what the game
// is and the way to sign up. The running contests are listed under it.
import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { SignInSheet } from '~/features/account'
import { Footer } from '~/features/legal'
import type { MapView } from '~/shared/geo/view/map-view'
import { homeGlobe } from '~/shared/geo/view/skin'
import { APP_NAME } from '~/shared/ui/app-name'
import { Button } from '~/shared/ui/Button'
import { Globe } from '~/shared/ui/Globe'

import { kenyaDate, untilGoLive } from './countdown'
import { HomeStickers } from './HomeStickers'

export type RunningContest = {
  code: string
  partnerName: string
  prize: string
  city: string
  countryName: string
  lastDay: string
}

/** Time to the go-live date, once the browser has the clock (nothing on the server render). */
function useGoLiveCountdown(goLiveAt: string | null) {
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

export function Landing({
  contests,
  goLiveAt,
}: {
  contests: RunningContest[]
  goLiveAt: string | null
}) {
  const [signingUp, setSigningUp] = useState(false)
  const left = useGoLiveCountdown(goLiveAt)
  // the card waits for the globe, as on Today: nothing but the name shows until the map is drawn
  const [drawn, setDrawn] = useState(false)
  const [view, setView] = useState<MapView | null>(null)

  return (
    <div className="h-dvh overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[560px] flex-col web:grid web:max-w-[1120px] web:grid-cols-[minmax(0,1.1fr)_minmax(0,440px)] web:grid-rows-[auto_1fr] web:content-center web:gap-x-14 web:px-10 web:py-6">
        <header className="p-4 pt-[calc(16px+env(safe-area-inset-top))] web:col-span-2">
          <span className="inline-block -rotate-3 rounded-xl border-3 border-ink bg-paper px-3 py-0.5 text-[26px] font-extrabold tracking-tight shadow-drop">
            {APP_NAME}
          </span>
        </header>
        <div
          data-testid="hero"
          className="relative min-h-[220px] flex-1 web:min-h-[min(70vh,640px)]"
        >
          <div className="absolute inset-x-0 inset-y-1.5 flex items-center justify-center [container-type:size]">
            <Globe
              className={`size-[min(92cqw,100cqh,380px)] web:size-[min(92cqw,100cqh,64vh,560px)] ${drawn ? 'animate-grow' : 'invisible'}`}
              options={homeGlobe}
              quick
              onReady={(ready) => {
                ready.spin(true)
                setView(ready)
                // two frames: the first draw is made when the box is measured, after this one
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => {
                    performance.mark('globe-drawn')
                    setDrawn(true)
                  }),
                )
              }}
              // without a map the card still shows
              onFailed={() => setDrawn(true)}
            >
              <HomeStickers view={view} />
            </Globe>
          </div>
        </div>
        <div
          data-testid="landing-card"
          className={`${drawn ? 'animate-grow' : 'invisible'} mx-auto mb-4 flex w-[calc(100%-32px)] flex-col gap-3.5 rounded-3xl border-3 border-ink bg-paper p-5 shadow-sheet web:m-0 web:w-auto web:gap-[18px] web:self-center web:p-7`}
        >
          <h1 className="text-[34px] font-extrabold leading-none tracking-tight web:text-[44px]">
            Preview
          </h1>
          <p>Five brands and athletes a day. Drop a pin where each one is from.</p>
          <p>We are not open yet. Join the waitlist and you get one game now.</p>
          {goLiveAt && <p>GeoBrand opens to everyone on {kenyaDate(goLiveAt)}.</p>}
          {left && (
            <p className="font-bold">
              Opens to everyone in <span data-testid="go-live-countdown">{left}</span>
            </p>
          )}
          <Button look="primary" onClick={() => setSigningUp(true)}>
            Join the waitlist
          </Button>
          <p className="text-[13px]">Already joined? The same button signs you in.</p>
          {contests.length > 0 && (
            <section aria-label="Running challenges" className="flex flex-col gap-2">
              <h2 className="text-lg font-extrabold">Running challenges</h2>
              <ul className="flex flex-col gap-2">
                {contests.map((c) => (
                  <li key={c.code}>
                    <Link
                      to="/challenge/$code"
                      params={{ code: c.code }}
                      className="block rounded-xl border-3 border-ink px-3 py-2 font-bold"
                    >
                      {c.partnerName}
                      <span className="block text-sm font-normal">
                        {c.prize} · {c.city}, {c.countryName} ·{' '}
                        <span className="whitespace-nowrap">to {c.lastDay}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Footer logoDev={false} />
        </div>
      </div>
      <SignInSheet reason={signingUp ? 'preview' : null} onClose={() => setSigningUp(false)} />
    </div>
  )
}
