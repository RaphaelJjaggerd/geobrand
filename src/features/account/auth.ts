import { createServerOnlyFn } from '@tanstack/react-start'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { admin, anonymous, magicLink } from 'better-auth/plugins'
import { eq } from 'drizzle-orm'

import { cookieRef, REF, urlRef } from '~/core/ref'
import { db } from '~/shared/db/client'
import * as schema from '~/shared/db/schema'
import { mail } from '~/shared/platform/mail'

import { roleFor } from '~/shared/platform/admin-emails'
import { cancelSubscription } from './cancel-subscription.server'
import { linkGuest } from './link-guest.server'
import { defaultNickname, nicknameInput } from './nickname'
import { facebookKeys, googleKeys } from './provider-keys'
import { scrubBanReason } from './scrub-ban-reason.server'
import { facebookOn } from './sign-in-methods.server'

const MAGIC_LINK_MINUTES = 5
// verification and password reset links
const EMAIL_LINK_SECONDS = 60 * 60

/** What must happen before an account is deleted, by its owner or by the admin. */
export const beforeAccountDelete = createServerOnlyFn(async (userId: string) => {
  await cancelSubscription(userId)
  await scrubBanReason(db(), userId)
})

// bans and roles; the app uses the plugin's hooks and columns, not its endpoints
const adminPlugin = admin()

const createAuth = () =>
  betterAuth({
    // The admin plugin's endpoints change users with no audit row (PRD §3.9). The admin
    // screens write through `audited` instead.
    disabledPaths: Object.values(adminPlugin.endpoints).map((endpoint) => endpoint.path),
    database: drizzleAdapter(db(), { provider: 'pg', schema }),
    user: {
      // Your account changes it through /update-user. A new account's is set by the
      // create hook below, whatever the sign-up sent.
      additionalFields: {
        nickname: { type: 'string', required: false, validator: { input: nicknameInput } },
        // set by the create hook only, and never sent to the player (§3.15)
        ref: { type: 'string', required: false, input: false, returned: false },
      },
      // The foreign keys keep or drop what the user did (PRD §3.3). With no password sent,
      // Better Auth refuses a session over a day old.
      deleteUser: { enabled: true, beforeDelete: (user) => beforeAccountDelete(user.id) },
    },
    // Password sign-in works only once the address is verified, so nobody can claim
    // someone else's (PRD §3.6).
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      resetPasswordTokenExpiresIn: EMAIL_LINK_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) =>
        mail().send({
          to: user.email,
          subject: 'Reset your password',
          text: `Open this link to choose a new password:\n${url}\n\nIt works once and expires in an hour.`,
        }),
      // The sign-up answers as if it had worked, so that it does not tell a stranger who
      // has an account; the address's owner is told here.
      onExistingUserSignUp: ({ user }) =>
        mail().send({
          to: user.email,
          subject: 'You already have an account',
          text: 'Someone, hopefully you, tried to sign up with this address, which already has an account. Sign in with a sign-in link, or use "Forgot password" to set a new password.',
        }),
    },
    emailVerification: {
      expiresIn: EMAIL_LINK_SECONDS,
      // a refused sign-in mails a fresh link
      sendOnSignIn: true,
      // opened in the guest's browser, this signs in and so links the guest
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url }) =>
        mail().send({
          to: user.email,
          subject: 'Confirm your email',
          text: `Open this link to confirm your email and sign in:\n${url}\n\nIt expires in an hour. If you did not create an account, ignore this email.`,
        }),
    },
    // An email that already has an account signs in to it; Better Auth does this for
    // Google and Facebook only when they report the address verified.
    socialProviders: {
      google: googleKeys() ?? undefined,
      facebook: facebookKeys() ?? undefined,
    },
    // The providers are fixed when the server starts, but the Facebook flag applies without
    // a deploy, so each request that names Facebook is checked here.
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // the path is the route's pattern; sign-in and linking name the provider in the body
        const provider =
          ctx.path === '/callback/:id'
            ? ctx.params?.id
            : (ctx.body as { provider?: unknown } | undefined)?.provider
        if (provider === 'facebook' && !(await facebookOn()))
          throw new APIError('FORBIDDEN', { message: 'Facebook sign-in is off' })
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (created, context) => {
            // guests have no nickname
            const nickname = created.isAnonymous
              ? undefined
              : defaultNickname(created.name, created.email)
            // Only a verified address can be the owner's: a magic link verifies it, and a
            // password sign-up must not become admin before its email is confirmed.
            const role = created.emailVerified
              ? roleFor(created.email, typeof created.role === 'string' ? created.role : null)
              : created.role
            // a sign-in link carries the asking browser's ref, whichever browser opens it
            const url = context?.request?.url
            const ref =
              (url ? urlRef(url) : null) ?? cookieRef(context?.headers?.get('cookie')) ?? undefined
            return { data: { ...created, nickname, role, ref } }
          },
        },
        // an owner who signed up with a password becomes admin when the address is verified
        update: {
          after: async (updated) => {
            if (!updated.emailVerified || roleFor(updated.email) !== 'admin') return
            await db()
              .update(schema.user)
              .set({ role: 'admin' })
              .where(eq(schema.user.id, updated.id))
          },
        },
      },
      // An account made before its address was added to ADMIN_EMAILS (the owner signed in once
      // first) becomes admin at its next sign-in, before the session that carries the role.
      session: {
        create: {
          before: async (session) => {
            const [owner] = await db()
              .select({ email: schema.user.email, verified: schema.user.emailVerified })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
            if (!owner?.verified || roleFor(owner.email) !== 'admin') return
            await db()
              .update(schema.user)
              .set({ role: 'admin' })
              .where(eq(schema.user.id, session.userId))
          },
        },
      },
    },
    // Guests need an address in the user table; .invalid can never receive mail.
    plugins: [
      anonymous({
        emailDomainName: 'guest.invalid',
        // Runs on any sign-in from a guest's session, then the plugin deletes the guest.
        onLinkAccount: ({ anonymousUser, newUser }) =>
          linkGuest(anonymousUser.user.id, newUser.user.id),
      }),
      adminPlugin,
      magicLink({
        expiresIn: MAGIC_LINK_MINUTES * 60,
        sendMagicLink: ({ email, url }, context) => {
          const link = new URL(url)
          const ref = cookieRef(context?.headers?.get('cookie'))
          if (ref) link.searchParams.set(REF, ref)
          return mail().send({
            to: email,
            subject: 'Your sign-in link',
            text: `Open this link to sign in:\n${link}\n\nIt works once and expires in ${MAGIC_LINK_MINUTES} minutes.`,
          })
        },
      }),
    ],
  })

let shared: ReturnType<typeof createAuth> | undefined

/**
 * The app's one Better Auth instance, built on first use. Server only: the
 * wrapper also keeps this file's imports out of the browser bundle, which loads
 * the feature index for `ensureGuest`.
 */
export const auth = createServerOnlyFn(() => (shared ??= createAuth()))
