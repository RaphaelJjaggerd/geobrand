import { createFileRoute } from '@tanstack/react-router'

import { ADS_TXT } from '~/features/adsense'

export const Route = createFileRoute('/ads.txt')({
  server: {
    handlers: {
      GET: () =>
        new Response(ADS_TXT, { headers: { 'content-type': 'text/plain; charset=utf-8' } }),
    },
  },
})
