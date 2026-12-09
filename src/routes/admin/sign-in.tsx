import { createFileRoute } from '@tanstack/react-router'

import { SignIn } from '~/features/admin'

export const Route = createFileRoute('/admin/sign-in')({ component: SignIn })
