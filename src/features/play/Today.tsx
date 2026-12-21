// The home screen: the turning globe and the card that starts a game.
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { PREVIEW_LOCKED, roundName, type RoundNumber } from '~/core/preview'
import {
  AccountSheet,
  ensureGuest,
  SignInSheet,
  useAccount,
  type SignInReason,
} from '~/features/account'
import { HelpSheet } from '~/features/help'
import { Footer } from '~/features/legal'
import type { MapView } from '~/shared/geo/view/map-view'
import { homeGlobe } from '~/shared/geo/view/skin'
import { APP_NAME } from '~/shared/ui/app-name'
import { Button, IconButton } from '~/shared/ui/Button'
import { Chip } from '~/shared/ui/Chip'
import { Globe } from '~/shared/ui/Globe'
import { HelpIcon } from '~/shared/ui/icons'
import { Shell } from '~/shared/ui/Shell'
import { useToast } from '~/shared/ui/useToast'

import { shortDate, untilNextRound } from './countdown'
import { logoDevCredit, timerSeconds, todayStatus } from './functions'
import { HomeStickers } from './HomeStickers'
import { localDate } from './local-date'
import { PracticeSheet } from './PracticeSheet'
import { WaitlistCard } from './WaitlistCard'

/** `waitlist`: the preview holds this account to one game, with the other modes locked. */
export function Today({ waitlist = false }: { waitlist?: boolean }) {
  const [help, setHelp] = useState(false)
  const [toast, showToast] = useToast()
  const soon = () => showToast('Coming soon.')
  const [account, renamed] = useAccount()
  const [signIn, setSignIn] = useState<SignInReason | null>(null)
  // an account is asked for only when something needs one
  const needsAccount = (reason: SignInReason) => () => (account ? soon() : setSignIn(reason))
  const [practising, setPractising] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const navigate = useNavigate()
  const [finished, setFinished] = useState(false)
  // whether a waitlisted player's one game is gone; undefined until the server says
  const [used, setUsed] = useState<boolean>()
  const [roundNumber, setRoundNumber] = useState<RoundNumber | null>(null)
  // the server does not know the player's clock, so these start empty
  const [date, setDate] = useState<string | null>(null)
  const [countdown, setCountdown] = useState('')
  const [view, setView] = useState<MapView | null>(null)
  // the card waits for the globe: nothing but the header shows until the map is drawn
  const [drawn, setDrawn] = useState(false)
  const [logoDev, setLogoDev] = useState(false)
  const [seconds, setSeconds] = useState<number>()

  useEffect(() => {
    logoDevCredit().then(setLogoDev).catch(console.error)
    timerSeconds().then(setSeconds).catch(console.error)
  }, [])

  // the clock ticks, and the round flips at the player's local midnight
  useEffect(() => {
    const tick = () => {
      setCountdown(untilNextRound())
      setDate(localDate())
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!date) return
    ensureGuest()
      .then(() => todayStatus({ data: { date } }))
      .then((status) => {
        setFinished(status.finished)
        setRoundNumber(status.roundNumber)
        setUsed(status.used)
      })
      // the card still offers the round; the server refuses a second one
      .catch((error: unknown) => {
        console.error(error)
        setUsed(false)
      })
  }, [date])

  // a waitlisted player's card waits to know which it is, so Play never flashes by
  const cardReady = drawn && (!waitlist || used !== undefined)

  return (
    <Shell current="/" toast={toast}>
      <div className="mx-auto flex min-h-full w-full max-w-[560px] flex-col web:grid web:max-w-[1120px] web:grid-cols-[minmax(0,1.1fr)_minmax(0,440px)] web:grid-rows-[auto_1fr] web:content-center web:gap-x-14 web:px-10 web:py-6">
        <header className="flex items-center justify-between p-4 pt-[calc(16px+env(safe-area-inset-top))] web:col-span-2">
          <span className="-rotate-3 rounded-xl border-3 border-ink bg-paper px-3 py-0.5 text-[26px] font-extrabold tracking-tight shadow-drop">
            {APP_NAME}
          </span>
          <div className="flex items-center gap-2">
            <IconButton label="How to play" round onClick={() => setHelp(true)}>
              <HelpIcon />
            </IconButton>
            <span data-testid="account-chip">
              <Chip onClick={account ? () => setAccountOpen(true) : needsAccount('account')}>
                <span className="max-w-[10ch] truncate">{account?.nickname ?? 'Sign in'}</span>
              </Chip>
            </span>
          </div>
        </header>

        <div
          data-testid="hero"
          className="relative min-h-[220px] flex-1 web:min-h-[min(70vh,640px)]"
        >
          {/* The globe takes the largest square the hero has room for. The units are read from
              an absolute layer: on the hero itself they come out as 0 in the phone column. */}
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
              // without a map the card still offers the round
              onFailed={() => setDrawn(true)}
            >
              <HomeStickers view={view} />
            </Globe>
          </div>
        </div>

        <div
          data-testid="today-card"
          className={`${cardReady ? 'animate-grow' : 'invisible'} mx-auto mb-4 flex w-[calc(100%-32px)] flex-col gap-3.5 rounded-3xl border-3 border-ink bg-paper p-5 shadow-sheet web:m-0 web:w-auto web:gap-[18px] web:self-center web:p-7`}
        >
          {waitlist && used ? (
            <WaitlistCard />
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <h1 className="whitespace-nowrap text-[clamp(24px,7vw,34px)] font-extrabold leading-none tracking-tight web:text-[44px]">
                  {roundNumber === null ? "Today's round" : roundName(roundNumber)}
                </h1>
                <span
                  data-testid="round-date"
                  // empty until hydration; hidden, not removed, so the card keeps its height and the
                  // globe is not resized when the date arrives
                  className={`shrink-0 whitespace-nowrap rounded-lg border-2 border-ink bg-mist px-2 py-[3px] text-[13px] font-bold ${date ? '' : 'invisible'}`}
                >
                  {date ? shortDate(date) : ' '}
                </span>
              </div>
              <p>Five brands and athletes. Drop a pin where each one is from.</p>
              <Button look="primary" onClick={() => void navigate({ to: '/play' })}>
                {finished ? "See today's result" : 'Play today'}
              </Button>
              <div className={`grid gap-2.5 ${waitlist ? '' : 'grid-cols-2'}`}>
                {!waitlist && (
                  <Button
                    look="lime"
                    className="whitespace-nowrap px-2!"
                    onClick={() => setPractising(true)}
                  >
                    Practice
                  </Button>
                )}
                <Button
                  look="sun"
                  className="whitespace-nowrap px-2!"
                  onClick={() => void navigate({ to: '/rooms' })}
                >
                  Play friends
                </Button>
              </div>
              {waitlist && (
                <p data-testid="locked" className="text-[13px] font-bold">
                  {PREVIEW_LOCKED}.
                </p>
              )}
              <div
                className={`flex items-center text-[13px] ${waitlist ? 'justify-end' : 'justify-between'}`}
              >
                {!waitlist && (
                  <span>
                    Next round in <span data-testid="countdown">{countdown}</span>
                  </span>
                )}
                <span className="flex gap-4">
                  <button
                    type="button"
                    className="py-1 font-extrabold underline"
                    onClick={() => void navigate({ to: '/challenges' })}
                  >
                    Challenges
                  </button>
                  <button
                    type="button"
                    className="py-1 font-extrabold underline"
                    onClick={() => void navigate({ to: '/plus' })}
                  >
                    Go Plus
                  </button>
                </span>
              </div>
            </>
          )}
          <Footer logoDev={logoDev} />
        </div>
      </div>

      <HelpSheet
        open={help}
        onClose={() => setHelp(false)}
        logoDev={logoDev}
        timerSeconds={seconds}
      />
      <PracticeSheet
        open={practising}
        onClose={() => setPractising(false)}
        onBrands={() => void navigate({ to: '/practice' })}
      />
      {/* a tap made before the session is read waits for it: only a guest is asked */}
      <SignInSheet reason={account === null ? signIn : null} onClose={() => setSignIn(null)} />
      {account && (
        <AccountSheet
          open={accountOpen}
          nickname={account.nickname}
          onRenamed={renamed}
          onClose={() => setAccountOpen(false)}
        />
      )}
    </Shell>
  )
}
