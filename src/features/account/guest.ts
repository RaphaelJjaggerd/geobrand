import { createAuthClient, type BetterAuthClientOptions } from 'better-auth/client'
import { anonymousClient, inferAdditionalFields, magicLinkClient } from 'better-auth/client/plugins'

export const createGuestClient = (options?: BetterAuthClientOptions) =>
  createAuthClient({
    ...options,
    plugins: [
      anonymousClient(),
      magicLinkClient(),
      inferAdditionalFields({ user: { nickname: { type: 'string', required: false } } }),
    ],
  })

/**
 * Signs the browser in as a guest when it has no session (PRD §3.2). Await it
 * before any call that needs a user. Calls that overlap share one attempt.
 */
export function createEnsureGuest(client: ReturnType<typeof createGuestClient>) {
  let running: Promise<void> | undefined

  async function signInIfNeeded() {
    // A failed session check is not "no session": signing in then could replace one.
    const session = await client.getSession()
    if (session.error) throw new Error('guest: session check failed', { cause: session.error })
    if (session.data) return
    const { error } = await client.signIn.anonymous()
    if (error) throw new Error('guest: anonymous sign-in failed', { cause: error })
  }

  return () => (running ??= signInIfNeeded().finally(() => (running = undefined)))
}

/** The browser's one auth client. */
export const authClient = createGuestClient()

export const ensureGuest = createEnsureGuest(authClient)
