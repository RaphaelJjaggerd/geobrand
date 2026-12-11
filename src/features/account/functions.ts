import { createServerFn } from '@tanstack/react-start'

import { offeredSignInMethods } from './sign-in-methods.server'

export const signInMethods = createServerFn({ method: 'GET' }).handler(() => offeredSignInMethods())
