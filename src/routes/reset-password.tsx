import { createFileRoute } from '@tanstack/react-router'

import { ResetPassword } from '~/features/account'

export const Route = createFileRoute('/reset-password')({
  // anything else in the address bar is ignored, and reads as a dead link
  validateSearch: (search): { token?: string } =>
    typeof search.token === 'string' ? { token: search.token } : {},
  component: Page,
})

function Page() {
  return <ResetPassword token={Route.useSearch().token} />
}
