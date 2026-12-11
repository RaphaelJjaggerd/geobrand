// Stands in for Google's token exchange inside the dev server's worker: the id token
// names the person whose email is the authorization code. Nothing else is stubbed.

/** Who Google says is signing in, besides the email. */
export const googlePerson = { sub: 'google-1', name: 'Pat Player', email_verified: true }

const real = globalThis.fetch
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function stubGoogleTokenExchange() {
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== 'https://oauth2.googleapis.com/token') return real(input, init)
    const email = new URLSearchParams(String(init?.body)).get('code')
    const idToken = `${part({ alg: 'RS256' })}.${part({ ...googlePerson, email })}.unsigned`
    return Response.json({ access_token: 'stub', token_type: 'Bearer', id_token: idToken })
  }
}
