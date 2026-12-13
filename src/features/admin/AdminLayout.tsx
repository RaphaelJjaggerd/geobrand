// The frame of every admin page after sign-in: the screens in a side nav (a wrapped list at the
// top on a phone), the page beside it.
import { Link, Outlet } from '@tanstack/react-router'

import { APP_NAME } from '~/shared/ui/app-name'

// two groups, split by a line: the site as a whole, then the game's own content
const sections = [
  {
    title: 'Site',
    screens: [
      { to: '/admin', label: 'Overview' },
      { to: '/admin/players', label: 'Players' },
      { to: '/admin/payments', label: 'Payments' },
      { to: '/admin/analytics', label: 'Analytics' },
      { to: '/admin/settings', label: 'Settings' },
      { to: '/admin/audit', label: 'Audit log' },
    ],
  },
  {
    title: 'Game',
    screens: [
      { to: '/admin/entries', label: 'Entries' },
      { to: '/admin/categories', label: 'Categories' },
      { to: '/admin/rounds', label: 'Rounds' },
      { to: '/admin/review', label: 'Review queue' },
      { to: '/admin/rooms', label: 'Rooms' },
    ],
  },
] as const

export function AdminLayout({ email }: { email: string }) {
  return (
    <div className="flex min-h-dvh flex-col bg-paper md:flex-row">
      <aside className="flex flex-col gap-3 border-b-3 border-ink p-4 md:sticky md:top-0 md:h-dvh md:w-56 md:flex-none md:gap-6 md:overflow-y-auto md:border-r-3 md:border-b-0">
        <strong className="text-xl font-extrabold">{APP_NAME} admin</strong>
        <nav aria-label="Admin screens" className="flex flex-col gap-2 font-bold md:gap-3">
          {sections.map((section, i) => (
            <div
              key={section.title}
              className={`flex flex-col gap-1.5 md:gap-1 ${i > 0 ? 'border-t-2 border-ink/20 pt-2 md:pt-3' : ''}`}
            >
              <span className="text-xs font-extrabold tracking-wider text-faded uppercase md:px-3">
                {section.title}
              </span>
              <div className="flex flex-wrap gap-x-4 gap-y-2 md:flex-col md:gap-1">
                {section.screens.map((screen) => (
                  <Link
                    key={screen.to}
                    to={screen.to}
                    // Overview is the parent of every screen, so only it needs an exact match;
                    // the others stay marked on their own sub-pages (an entry's editor under Entries)
                    activeOptions={{ exact: screen.to === '/admin' }}
                    className="underline-offset-4 aria-[current=page]:underline md:rounded-xl md:px-3 md:py-2 md:hover:bg-mist md:aria-[current=page]:bg-ink md:aria-[current=page]:text-paper md:aria-[current=page]:no-underline"
                  >
                    {screen.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <span className="truncate text-sm text-faded md:mt-auto" title={email}>
          {email}
        </span>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:px-8 md:py-6">
        <div className="mx-auto max-w-[1400px]">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
