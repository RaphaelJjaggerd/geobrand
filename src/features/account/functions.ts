import { createServerFn } from '@tanstack/react-start'

import { googleKeys } from './google-keys'

/** Which sign-in methods this server offers besides the magic link, which is always on. */
export const signInMethods = createServerFn({ method: 'GET' }).handler(() => ({
  google: googleKeys() !== null,
}))
