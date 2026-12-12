// The app shell: the view scrolls inside a screen-high box, and the nav pill floats over
// it, at the bottom on a phone and in the header row on web.
import type { ReactNode } from 'react'

import { ArchiveIcon, GlobeIcon, StatsIcon } from './icons'
import { Tabs } from './Tabs'
import { Toast } from './Toast'

const tabs = [
  { href: '/', label: 'Today', icon: <GlobeIcon /> },
  { href: '/archive', label: 'Archive', icon: <ArchiveIcon /> },
  { href: '/stats', label: 'Stats', icon: <StatsIcon /> },
]

type Props = {
  current?: '/' | '/archive' | '/stats'
  toast?: string | null
  children: ReactNode
}

export function Shell({ current, toast = null, children }: Props) {
  return (
    <div className="relative flex h-dvh flex-col overflow-hidden">
      <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-[calc(84px+env(safe-area-inset-bottom))] web:pb-0">
        {children}
      </main>
      <div className="absolute bottom-[calc(12px+env(safe-area-inset-bottom))] left-1/2 z-10 w-max -translate-x-1/2 web:top-9 web:bottom-auto">
        <Tabs tabs={tabs} current={current} />
      </div>
      <Toast message={toast} />
    </div>
  )
}
