// What a visitor without an account sees at `/` during the preview (PRD §3.15): what the game
// is and the way to sign up. The running contests join it with card 9.4.
import { useState } from 'react'

import { SignInSheet } from '~/features/account'
import { Footer } from '~/features/legal'
import { homeGlobe } from '~/shared/geo/view/skin'
import { APP_NAME } from '~/shared/ui/app-name'
import { Button } from '~/shared/ui/Button'
import { Globe } from '~/shared/ui/Globe'

export function Landing() {
  const [signingUp, setSigningUp] = useState(false)

  return (
    <div className="h-dvh overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[560px] flex-col gap-4 p-4 pt-[calc(16px+env(safe-area-inset-top))]">
        <header>
          <span className="inline-block -rotate-3 rounded-xl border-3 border-ink bg-paper px-3 py-0.5 text-[26px] font-extrabold tracking-tight shadow-drop">
            {APP_NAME}
          </span>
        </header>
        <div className="relative min-h-[220px] flex-1">
          <div className="absolute inset-0 flex items-center justify-center [container-type:size]">
            <Globe
              className="size-[min(92cqw,100cqh,380px)]"
              options={homeGlobe}
              onReady={(view) => view.spin(true)}
            />
          </div>
        </div>
        <div className="flex flex-col gap-3.5 rounded-3xl border-3 border-ink bg-paper p-5 shadow-sheet">
          <h1 className="text-[34px] font-extrabold leading-none tracking-tight">Preview</h1>
          <p>Five brands and athletes a day. Drop a pin where each one is from.</p>
          <p>We are not open to everyone yet: playing needs a free account.</p>
          <Button look="primary" onClick={() => setSigningUp(true)}>
            Sign up or sign in
          </Button>
          <Footer logoDev={false} />
        </div>
      </div>
      <SignInSheet reason={signingUp ? 'preview' : null} onClose={() => setSigningUp(false)} />
    </div>
  )
}
