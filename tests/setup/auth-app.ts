// The app on a dev server and a browser that keeps its cookies, for the sign-in tests.
import { fileURLToPath } from 'node:url'

import { createServer, type Plugin } from 'vite'
import { expect } from 'vitest'

/**
 * The dev server runs server code in a worker, out of reach of a test file's globals, so
 * auth.ts is made to import the Google and Facebook stubs there.
 */
export const stubProviders: Plugin = {
  name: 'stub-sign-in-providers',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/features/account/auth.ts')) return
    const imports = ['google', 'facebook'].map((provider) => {
      const stub = fileURLToPath(new URL(`./${provider}-token-stub.install.ts`, import.meta.url))
      return `import ${JSON.stringify(stub.replaceAll('\\', '/'))};`
    })
    return { code: imports.join('') + code, map: null }
  },
}

export async function startApp(plugins: Plugin[] = []) {
  // for the test mail route
  process.env.TEST_MODE = '1'
  // mail stays local, whatever key a .env holds
  process.env.RESEND_API_KEY = ''
  // the start-up job deadlocks with a `beforeEach` truncate
  process.env.JOBS = 'off'
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
    plugins,
  })
  await server.listen()
  const address = server.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('dev server has no port')
  const origin = `http://127.0.0.1:${address.port}`

  /** Keeps cookies and sends its origin, as far as auth cares. */
  function browser() {
    const cookies = new Map<string, string>()
    return async (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers)
      headers.set('origin', origin)
      headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '))
      const response = await fetch(`${origin}${path}`, { ...init, headers, redirect: 'manual' })
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0]!
        const at = pair.indexOf('=')
        cookies.set(pair.slice(0, at), pair.slice(at + 1))
      }
      return response
    }
  }

  return { browser, close: () => server.close() }
}

export type Browser = ReturnType<Awaited<ReturnType<typeof startApp>>['browser']>

export const post = (request: Browser, path: string, body: object) =>
  request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

/** The id of whoever the browser is signed in as, or null. */
export async function sessionUserId(request: Browser) {
  const session = (await (await request('/api/auth/get-session')).json()) as {
    user: { id: string }
  } | null
  return session?.user.id ?? null
}

/** The last mail to this address, read from the test mail route. */
export async function lastMail(request: Browser, email: string) {
  const mail = await request(`/api/test/mail?to=${encodeURIComponent(email)}`)
  expect(mail.status).toBe(200)
  return (await mail.json()) as { subject: string; text: string }
}

/** Opens the link in the last mail to this address. */
export async function openMailedLink(request: Browser, email: string) {
  const { text } = await lastMail(request, email)
  // Better Auth builds the link with its default address.
  const url = new URL(text.match(/https?:\/\/\S+/)![0])
  return request(`${url.pathname}${url.search}`)
}

export const signUp = (request: Browser, email: string, password: string) =>
  post(request, '/api/auth/sign-up/email', { name: '', email, password, callbackURL: '/' })

export const signIn = (request: Browser, email: string, password: string) =>
  post(request, '/api/auth/sign-in/email', { email, password })

type Provider = 'google' | 'facebook'

export const askProvider = (request: Browser, provider: Provider) =>
  post(request, '/api/auth/sign-in/social', { provider, callbackURL: '/' })

/** Starts at the provider's button and returns the state it would send back. */
export async function startProvider(request: Browser, provider: Provider) {
  const asked = await askProvider(request, provider)
  expect(asked.status).toBe(200)
  const { url } = (await asked.json()) as { url: string }
  return new URL(url).searchParams.get('state')!
}

/** Starts at the provider's button and comes back to the callback with the code. */
export async function backFromProvider(request: Browser, provider: Provider, code: string) {
  const query = new URLSearchParams({ code, state: await startProvider(request, provider) })
  const back = await request(`/api/auth/callback/${provider}?${query}`)
  expect(back.status).toBe(302)
  return back
}
