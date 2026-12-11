import { createServerOnlyFn } from '@tanstack/react-start'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { admin, anonymous, magicLink } from 'better-auth/plugins'

import { db } from '~/shared/db/client'
import * as schema from '~/shared/db/schema'
import { mail } from '~/shared/platform/mail'

import { roleFor } from './admin-emails'
import { googleKeys } from './google-keys'
import { linkGuest } from './link-guest.server'
import { defaultNickname } from './nickname'

const MAGIC_LINK_MINUTES = 5

const createAuth = () =>
  betterAuth({
    database: drizzleAdapter(db(), { provider: 'pg', schema }),
    // input: false: no auth request may set it; Your account (4.3) will.
    user: { additionalFields: { nickname: { type: 'string', required: false, input: false } } },
    // An email that already has an account signs in to it; Better Auth does this for
    // Google only when Google reports the address verified.
    socialProviders: { google: googleKeys() ?? undefined },
    databaseHooks: {
      user: {
        create: {
          before: async (created) => {
            // guests have no nickname
            const nickname = created.isAnonymous
              ? undefined
              : defaultNickname(created.name, created.email)
            // Only a verified address can be the owner's: a magic link verifies it, and a
            // password sign-up (4.1b) must not become admin before its email is confirmed.
            const role = created.emailVerified
              ? roleFor(created.email, typeof created.role === 'string' ? created.role : null)
              : created.role
            return { data: { ...created, nickname, role } }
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
      admin(),
      magicLink({
        expiresIn: MAGIC_LINK_MINUTES * 60,
        sendMagicLink: ({ email, url }) =>
          mail().send({
            to: email,
            subject: 'Your sign-in link',
            text: `Open this link to sign in:\n${url}\n\nIt works once and expires in ${MAGIC_LINK_MINUTES} minutes.`,
          }),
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
