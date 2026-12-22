// What Practice, Places, the Archive and Play friends show a waitlisted player (PRD §3.15).
import { useNavigate } from '@tanstack/react-router'
import type { ComponentProps } from 'react'

import { PREVIEW_LOCKED } from '~/core/preview'
import { lockedUntilLaunch } from './functions'
import { Button } from '~/shared/ui/Button'
import { Panel } from '~/shared/ui/Panel'
import { Shell } from '~/shared/ui/Shell'

// The locked screens' loader: asked first, so a locked screen never starts loading. When the
// question fails the screen opens as usual; the server refuses the play anyway.
export const askLocked = () =>
  lockedUntilLaunch().catch((error: unknown) => {
    console.error(error)
    return false
  })

export function OpensAtLaunch({
  title,
  current,
}: {
  title: string
  current?: ComponentProps<typeof Shell>['current']
}) {
  const navigate = useNavigate()
  return (
    <Shell current={current}>
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5 p-4 pt-[calc(16px+env(safe-area-inset-top))] web:pt-28">
        <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
        <Panel className="flex flex-col gap-3.5 p-4">
          <p data-testid="locked">{PREVIEW_LOCKED}.</p>
          <Button look="primary" onClick={() => void navigate({ to: '/' })}>
            Back to Today
          </Button>
        </Panel>
      </div>
    </Shell>
  )
}
