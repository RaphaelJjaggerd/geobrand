import { createRootRoute, HeadContent, Outlet, Scripts, useLocation } from '@tanstack/react-router'
import { useEffect } from 'react'

import { AdminLink, ensureGuest } from '~/features/account'
import { ADSENSE_PUBLISHER } from '~/features/ads'

import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'GeoBrand' },
      { name: 'google-adsense-account', content: ADSENSE_PUBLISHER },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/site.webmanifest' },
    ],
  }),
  component: Root,
})

function Root() {
  // Effects run in the browser only, so a plain page request creates no user.
  useEffect(() => {
    ensureGuest().catch((error: unknown) => console.error(error))
  }, [])

  // player pages only: Admin has its own menu, and the dev pages are not for players
  const playerPage = useLocation({
    select: ({ pathname }) => !/^\/(admin|dev)(\/|$)/.test(pathname),
  })

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {playerPage && <AdminLink />}
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}
