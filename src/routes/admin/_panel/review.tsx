import { createFileRoute } from '@tanstack/react-router'

import { adminReviewQueue, ReviewQueue } from '~/features/admin'

export const Route = createFileRoute('/admin/_panel/review')({
  loader: () => adminReviewQueue(),
  component: ReviewQueue,
})
