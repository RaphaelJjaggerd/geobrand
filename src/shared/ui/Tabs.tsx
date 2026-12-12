import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

export type Tab = { href: string; label: string; icon: ReactNode }

// The nav pill. Where it sits (bottom on a phone, header on web) is the shell's job.
export function Tabs({ tabs, current }: { tabs: Tab[]; current?: string }) {
  return (
    <nav
      aria-label="Main"
      className="inline-flex gap-1 rounded-full border-3 border-ink bg-paper p-1.5 shadow-drop"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          to={tab.href}
          activeOptions={{ exact: true }}
          aria-current={tab.href === current ? 'page' : undefined}
          className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-extrabold hover:bg-mist aria-[current=page]:bg-ink aria-[current=page]:text-lime"
        >
          {tab.icon}
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}
