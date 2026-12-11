import { useEffect, useState } from 'react'

import { authClient, ensureGuest } from './guest'
import { defaultNickname } from './nickname'

/** The signed-in account, or null for a guest (and until the session has been read). */
export function useAccount() {
  const [account, setAccount] = useState<{ nickname: string } | null>(null)

  useEffect(() => {
    ensureGuest()
      .then(() => authClient.getSession())
      .then(({ data }) => {
        const user = data?.user
        if (!user || user.isAnonymous) return
        // accounts made before nicknames had a default have none
        setAccount({ nickname: user.nickname || defaultNickname(user.name, user.email) })
      })
      // the screen then treats the player as a guest
      .catch(console.error)
  }, [])

  return account
}
