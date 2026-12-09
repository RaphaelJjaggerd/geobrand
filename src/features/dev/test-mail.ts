// Lets the end-to-end run read the last mail sent to an address (PRD §6). Test mode only.
import { createServerOnlyFn } from '@tanstack/react-start'

import { lastMessage } from '~/shared/platform/mail'

export const readTestMail = createServerOnlyFn((request: Request) => {
  if (process.env.TEST_MODE !== '1') return new Response(null, { status: 404 })
  const to = new URL(request.url).searchParams.get('to')
  const message = to ? lastMessage(to) : undefined
  return message ? Response.json(message) : new Response(null, { status: 404 })
})
