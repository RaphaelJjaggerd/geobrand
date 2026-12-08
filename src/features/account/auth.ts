import { createServerOnlyFn } from '@tanstack/react-start'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { admin, anonymous } from 'better-auth/plugins'

import { db } from '~/shared/db/client'
import * as schema from '~/shared/db/schema'

const createAuth = () =>
  betterAuth({
    database: drizzleAdapter(db(), { provider: 'pg', schema }),
    // input: false: no auth request may set it; Your account (4.3) will.
    user: { additionalFields: { nickname: { type: 'string', required: false, input: false } } },
    // Guests need an address in the user table; .invalid can never receive mail.
    plugins: [anonymous({ emailDomainName: 'guest.invalid' }), admin()],
  })

let shared: ReturnType<typeof createAuth> | undefined

/**
 * The app's one Better Auth instance, built on first use. Server only: the
 * wrapper also keeps this file's imports out of the browser bundle, which loads
 * the feature index for `ensureGuest`.
 */
export const auth = createServerOnlyFn(() => (shared ??= createAuth()))
