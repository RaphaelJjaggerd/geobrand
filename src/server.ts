import handler, { createServerEntry } from '@tanstack/react-start/server-entry'

export default createServerEntry({
  fetch: (request: Request) => handler.fetch(request),
})
