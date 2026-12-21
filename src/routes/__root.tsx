import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import { useEffect } from 'react'

import { ADSENSE_PUBLISHER } from '~/features/adsense'
import { ensureGuest } from '~/features/account'

import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'GeoBrand' },
      { name: 'google-adsense-account', content: ADSENSE_PUBLISHER },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: Root,
})

function Root() {
  // Effects run in the browser only, so a plain page request creates no user.
  useEffect(() => {
    ensureGuest().catch((error: unknown) => console.error(error))
  }, [])

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}
