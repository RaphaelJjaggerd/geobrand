import { createFileRoute } from '@tanstack/react-router'

import { adsRewardResponse } from '~/features/play'

export const Route = createFileRoute('/api/ads/reward')({
  server: { handlers: { POST: ({ request }) => adsRewardResponse(request) } },
})
