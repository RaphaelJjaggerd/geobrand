// Stands in for Facebook inside the dev server's worker: the token exchange, and the two
// Graph calls Better Auth makes with the token (is it ours, and whose is it). The
// authorization code is the person's email, with the address unverified if the code starts
// with "unverified:". Nothing else is stubbed.

/** Who Facebook says is signing in, besides the email. */
export const facebookPerson = { id: 'facebook-1', name: 'Fran Player' }

const real = globalThis.fetch

export function stubFacebookTokenExchange() {
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.hostname !== 'graph.facebook.com') return real(input, init)
    if (url.pathname.endsWith('/oauth/access_token')) {
      const code = new URLSearchParams(await request.text()).get('code')!
      // the code travels on as the token, so that /me knows who it is
      return Response.json({ access_token: code, token_type: 'Bearer' })
    }
    if (url.pathname === '/debug_token') {
      const appId = url.searchParams.get('access_token')!.split('|')[0]
      return Response.json({ data: { is_valid: true, app_id: appId, user_id: facebookPerson.id } })
    }
    if (url.pathname === '/me') {
      const code = request.headers.get('authorization')!.replace(/^Bearer /, '')
      const email = code.replace(/^unverified:/, '')
      return Response.json({
        ...facebookPerson,
        email,
        email_verified: email === code,
        picture: { data: { url: 'https://example.com/fran.png' } },
      })
    }
    throw new Error(`The Facebook stub has no answer for ${url.pathname}`)
  }
}
