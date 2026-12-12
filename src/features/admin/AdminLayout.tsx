// The frame of every admin page after sign-in: a plain header with the screens.
import { Link, Outlet } from '@tanstack/react-router'

import { APP_NAME } from '~/shared/ui/app-name'

const screens = [
  { to: '/admin', label: 'Overview' },
  { to: '/admin/entries', label: 'Entries' },
  { to: '/admin/categories', label: 'Categories' },
  { to: '/admin/rounds', label: 'Rounds' },
  { to: '/admin/review', label: 'Review queue' },
  { to: '/admin/players', label: 'Players' },
  { to: '/admin/payments', label: 'Payments' },
  { to: '/admin/rooms', label: 'Rooms' },
  { to: '/admin/analytics', label: 'Analytics' },
  { to: '/admin/settings', label: 'Settings' },
  { to: '/admin/audit', label: 'Audit log' },
] as const

export function AdminLayout({ email }: { email: string }) {
  return (
    <div className="min-h-dvh bg-paper">
      <div className="mx-auto flex min-h-dvh max-w-[1120px] flex-col gap-4 p-4">
        <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b-3 border-ink pb-3">
          <strong className="text-xl font-extrabold">{APP_NAME} admin</strong>
          <nav aria-label="Admin screens" className="flex flex-wrap gap-x-4 gap-y-2 font-bold">
            {screens.map((screen) => (
              <Link
                key={screen.to}
                to={screen.to}
                activeOptions={{ exact: true }}
                className="underline-offset-4 aria-[current=page]:underline"
              >
                {screen.label}
              </Link>
            ))}
          </nav>
          <span className="ml-auto text-sm text-faded">{email}</span>
        </header>
        <main className="flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
