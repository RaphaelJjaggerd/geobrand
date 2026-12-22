import handler, { createServerEntry } from '@tanstack/react-start/server-entry'

import { cookieRef, REF, REF_DAYS, urlRef } from '~/core/ref'

export default createServerEntry({
  async fetch(request: Request) {
    const response = await handler.fetch(request)
    const ref = request.method === 'GET' ? urlRef(request.url) : null
    // the first ref wins; set by the server, as Safari drops a script's cookie after 7 days
    if (!ref || cookieRef(request.headers.get('cookie'))) return response
    const marked = new Response(response.body, response)
    marked.headers.append(
      'set-cookie',
      `${REF}=${ref}; Max-Age=${REF_DAYS * 24 * 60 * 60}; Path=/; SameSite=Lax; HttpOnly`,
    )
    return marked
  },
})
